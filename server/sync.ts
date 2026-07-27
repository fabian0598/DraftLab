import type { GameMap, InventoryBrawler, MapArchetype, PlayerProfile, RankedMatch } from "../shared/types.js";
import { brawlerImageUrl, displayName, isRankedBattleType, rankTierFromName, safeText } from "../shared/types.js";
import { enqueueCollectorTags, getMaps, getProfile, replaceMaps, replaceProfile, replaceTeamProfiles, saveMatches, savePlayerReference } from "./db.js";

const API = "https://api.brawlstars.com/v1";
const BRAWLTOOLS_API = "https://api.brawltools.net";

export const archetypeFor = (name: string, mode: string): MapArchetype => {
  const lower = name.toLowerCase();
  if (/cavern|bush|sneaky|swoosh|snake/.test(lower)) return "bushy";
  if (/open|shooting|dry|canopy/.test(lower)) return "open";
  if (/wall|fort|rock|canal|split/.test(lower)) return "walled";
  if (/lane|parallel|safe|mine/.test(lower)) return "laned";
  if (/center|field|ball/.test(lower) || mode === "Brawl Ball") return "close";
  return "mixed";
};

const title = displayName;
const rankedName = (raw: any) => raw?.rankedRankName ?? raw?.ranked?.name ?? raw?.currentRank?.name ?? (typeof raw?.currentRank === "string" ? raw.currentRank : undefined);
const withRank = (raw: any, fallback?: any) => ({
  ...raw,
  rankedRankName: rankedName(raw) ?? rankedName(fallback),
  rankedElo: raw?.rankedElo ?? raw?.ranked?.elo ?? raw?.currentRank?.elo ?? fallback?.rankedElo ?? fallback?.ranked?.elo ?? fallback?.currentRank?.elo
});

export function normalizeBrawler(raw: any, previous?: InventoryBrawler): InventoryBrawler {
  const item = (value: any) => value && Number.isFinite(Number(value.id)) ? { id: Number(value.id), name: displayName(value.name) } : undefined;
  return {
    id: raw.id,
    name: title(raw.name ?? `Brawler ${raw.id}`),
    power: raw.power ?? previous?.power ?? 1,
    trophies: raw.trophies ?? previous?.trophies ?? 0,
    prestige: raw.prestigeLevel ?? previous?.prestige ?? 0,
    role: displayName(previous?.role ?? "Damage Dealer"),
    imageUrl: brawlerImageUrl(raw.id),
    temporary: Boolean(raw.temporary ?? raw.isTemporary ?? raw.isTemporaryBrawler ?? false),
    owned: {
      gadget: item(raw.gadgets?.[0]) ?? previous?.owned.gadget,
      starPower: item(raw.starPowers?.[0]) ?? previous?.owned.starPower,
      gears: (raw.gears ?? previous?.owned.gears ?? []).map(item).filter(Boolean),
      hypercharge: item(raw.hyperCharges?.[0]) ?? previous?.owned.hypercharge,
      buffies: raw.buffies ? {
        gadget: Boolean(raw.buffies.gadget),
        starPower: Boolean(raw.buffies.starPower),
        hypercharge: Boolean(raw.buffies.hypercharge ?? raw.buffies.hyperCharge)
      } : previous?.owned.buffies
    } as InventoryBrawler["owned"]
  };
}

const normalizedTag = (tag: string | undefined | null) => `#${safeText(tag).toUpperCase().replace(/[^A-Z0-9]/g, "")}`;

async function brawlToolsPlayer(tag: string) {
  const response = await fetch(`${BRAWLTOOLS_API}/players/${encodeURIComponent(tag)}`, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`BrawlTools profile sync failed (${response.status})`);
  const body = await response.json() as any;
  return { ...(body.data ?? body), tag: body.data?.tag ?? body.tag ?? tag };
}

async function brawlToolsBattleLog(tag: string) {
  const response = await fetch(`${BRAWLTOOLS_API}/players/${encodeURIComponent(tag)}/battlelog?limit=25`, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(20_000) });
  if (!response.ok) return null;
  const body = await response.json() as any;
  return body.data ?? body;
}

function persistSyncedProfile(raw: any, battleLog: any, source: "supercell" | "brawltools", previousBrawlers: InventoryBrawler[] = []) {
  raw = withRank(raw);
  const previous = new Map(previousBrawlers.map(b => [b.id, b]));
  const profile: PlayerProfile = {
    tag: normalizedTag(raw.tag), name: displayName(raw.name), trophies: raw.trophies ?? 0, source, syncedAt: new Date().toISOString(),
    currentRank: rankTierFromName(raw.rankedRankName), rankedRankName: safeText(raw.rankedRankName) || undefined, rankedElo: raw.rankedElo,
    brawlers: (raw.brawlers ?? []).map((b: any) => normalizeBrawler(b, previous.get(b.id)))
  };
  replaceProfile(profile); savePlayerReference(profile);
  let importedMatches = 0;
  if (battleLog?.items) {
    const participantTags = battleLog.items.flatMap((item: any) => (item.battle?.teams ?? []).flat().map((player: any) => player.tag)).filter(Boolean);
    enqueueCollectorTags([profile.tag, ...participantTags], 10);
    const maps = getMaps();
    const matches: RankedMatch[] = battleLog.items.flatMap((item: any): RankedMatch[] => {
      const battle = item.battle ?? {}; const participants = (battle.teams ?? []).flat();
      const me = participants.find((p: any) => normalizedTag(p.tag) === normalizedTag(profile.tag));
      if (!me || !item.event?.map) return [];
      const map = maps.find(m => m.id === Number(item.event.id)) ?? maps.find(m => m.name.toLowerCase() === String(item.event.map).toLowerCase());
      if (!isRankedBattleType(battle.type)) return [];
      return [{ id: `${item.battleTime}-${me.brawler.id}-${item.event.id ?? item.event.map}`, playedAt: parseBattleTime(item.battleTime), mapId: map?.id ?? item.event.id ?? 0, mapName: title(item.event.map), mode: title(item.event.mode ?? battle.mode ?? "Unknown"), brawlerId: me.brawler.id, brawlerName: title(me.brawler.name), result: battle.result === "victory" ? "victory" : battle.result === "draw" ? "draw" : "defeat", duration: battle.duration, starPlayer: normalizedTag(battle.starPlayer?.tag ?? "") === normalizedTag(profile.tag) }];
    });
    saveMatches(matches); importedMatches = matches.length;
  }
  return { profile, importedMatches };
}

export async function syncTeamProfiles(playerTags: string[]) {
  const token = process.env.SUPERCELL_API_TOKEN;
  const ownTag = getProfile()?.tag;
  const tags = [...new Set(playerTags.map(normalizedTag).filter(tag => tag.length >= 3 && tag !== ownTag))].slice(0, 2);
  const profiles = await Promise.all(tags.map(async tag => {
    let raw: any; let source: "supercell" | "brawltools" = "brawltools";
    if (token) {
      const response = await fetch(`${API}/players/${encodeURIComponent(tag)}`, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } });
      if (response.ok) { raw = await response.json(); source = "supercell"; }
    }
    if (!raw) raw = await brawlToolsPlayer(tag);
    else if (!rankedName(raw)) { try { raw = withRank(raw, await brawlToolsPlayer(tag)); } catch { /* Keep the official profile if the public rank fallback is unavailable. */ } }
    raw = withRank(raw);
    return { tag: normalizedTag(raw.tag), name: displayName(raw.name), trophies: raw.trophies ?? 0, source, syncedAt: new Date().toISOString(), currentRank: rankTierFromName(raw.rankedRankName), rankedRankName: safeText(raw.rankedRankName) || undefined, rankedElo: raw.rankedElo, brawlers: (raw.brawlers ?? []).map((b: any) => normalizeBrawler(b)) } satisfies PlayerProfile;
  }));
  replaceTeamProfiles(profiles);
  profiles.forEach(savePlayerReference);
  return profiles;
}

export async function syncProfile(playerTag: string): Promise<{ profile: PlayerProfile; importedMatches: number }> {
  const token = process.env.SUPERCELL_API_TOKEN;
  const tag = normalizedTag(playerTag);
  const encoded = encodeURIComponent(tag);
  if (token) {
    try {
      const headers = { Authorization: `Bearer ${token}`, Accept: "application/json" };
      const [profileResponse, logResponse] = await Promise.all([fetch(`${API}/players/${encoded}`, { headers }), fetch(`${API}/players/${encoded}/battlelog`, { headers })]);
      if (profileResponse.ok) {
        let raw = await profileResponse.json();
        if (!rankedName(raw)) { try { raw = withRank(raw, await brawlToolsPlayer(tag)); } catch { /* The official profile can still be refreshed without the fallback. */ } }
        return persistSyncedProfile(raw, logResponse.ok ? await logResponse.json() : null, "supercell", getProfile()?.brawlers ?? []);
      }
    } catch { /* Use the public fallback below. */ }
  }
  return persistSyncedProfile(await brawlToolsPlayer(tag), await brawlToolsBattleLog(tag), "brawltools", getProfile()?.brawlers ?? []);
}

function parseBattleTime(value: string) {
  if (!value) return new Date().toISOString();
  const match = value.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})/);
  return match ? `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}.000Z` : new Date(value).toISOString();
}

export async function syncMapCatalog() {
  const response = await fetch("https://api.brawlapi.com/v1/maps", { headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`BrawlAPI map sync failed (${response.status})`);
  const body = await response.json() as any;
  const existing = getMaps();
  const byName = new Map((body.list ?? []).map((m: any) => [String(m.name).toLowerCase(), m]));
  const maps: GameMap[] = existing.map(map => {
    const current: any = byName.get(map.name.toLowerCase());
    if (!current) return map;
    const mode = title(current.gameMode?.name ?? map.mode);
    const name = title(current.name ?? map.name);
    return { ...map, externalId: Number(current.id), name, mode, imageUrl: current.imageUrl, archetype: archetypeFor(name, mode) };
  });
  replaceMaps(maps);
  return maps;
}
