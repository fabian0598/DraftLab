import { createHash } from "node:crypto";
import type { GameMap, MapMeta, RankTier } from "../shared/types.js";
import { displayName, isRankedBattleType, isRankedMode, rankTierFromName, safeText } from "../shared/types.js";
import { enqueueCollectorTags, getCollectorBatch, getCollectorStatus, getExternalMeta, getMaps, getObservedBattles, getProfile, markCollectorPolled, saveObservedBattle, saveSnapshot } from "./db.js";

const OFFICIAL_API = "https://api.brawlstars.com/v1";
const BRAWLTOOLS_API = "https://api.brawltools.net";

export type ObservedBattle = {
  id: string; battleTime: string; mapId?: number; mapName: string; mode: string;
  rank?: RankTier;
  winner: number | null; teams: Array<Array<{ tag: string; brawlerId: number; brawlerName: string; power: number }>>;
};

const title = displayName;
const normalizedTag = (tag: string) => `#${safeText(tag).toUpperCase().replace(/[^A-Z0-9]/g, "")}`;

function isRanked(item: any) {
  return isRankedBattleType(item?.battle?.type);
}

const profileRank = (raw: any) => rankTierFromName(raw?.rankedRankName ?? raw?.ranked?.name ?? raw?.currentRank?.name ?? raw?.currentRank);

function toIso(value: string) {
  const match = value?.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})/);
  return match ? `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}.000Z` : new Date(value || Date.now()).toISOString();
}

function normalizeObserved(item: any, queriedTag: string, maps: GameMap[], rank?: RankTier): ObservedBattle | null {
  if (!isRanked(item) || !Array.isArray(item?.battle?.teams)) return null;
  const teams: ObservedBattle["teams"] = item.battle.teams.map((team: any[]) => team.map(player => ({
    tag: normalizedTag(player.tag), brawlerId: Number(player.brawler?.id), brawlerName: title(String(player.brawler?.name ?? "Unknown")), power: Number(player.brawler?.power ?? 0)
  })));
  if (teams.length !== 2 || teams.some(team => !team.length)) return null;
  const ownTeam = teams.findIndex(team => team.some(player => player.tag === normalizedTag(queriedTag)));
  if (ownTeam < 0) return null;
  const result = String(item.battle.result ?? "").toLowerCase();
  const winner = result === "draw" ? null : result === "victory" ? ownTeam : 1 - ownTeam;
  const mapName = title(item.event?.map ?? "Unknown");
  const map = maps.find(candidate => candidate.name.toLowerCase() === mapName.toLowerCase());
  const participantKey = teams.flat().map(player => player.tag).sort().join("|");
  const fingerprint = createHash("sha256").update(`${item.battleTime}|${item.event?.id ?? mapName}|${participantKey}`).digest("hex");
  return { id: fingerprint, battleTime: toIso(item.battleTime), mapId: map?.id ?? item.event?.id, mapName, mode: title(String(item.event?.mode ?? item.battle?.mode ?? "Unknown")), rank, winner, teams };
}

export async function runOfficialCollector(limit = Number(process.env.COLLECTOR_BATCH_SIZE ?? 20)) {
  const token = process.env.SUPERCELL_API_TOKEN;
  if (!token) throw new Error("SUPERCELL_API_TOKEN is required for the official collector.");
  const profile = getProfile();
  if (profile?.tag) enqueueCollectorTags([profile.tag], 100);
  const batch = getCollectorBatch(Math.max(1, Math.min(limit, 100)));
  const maps = getMaps();
  let inserted = 0; let errors = 0; const discovered = new Set<string>();
  for (const tag of batch) {
    try {
      const encoded = encodeURIComponent(normalizedTag(tag));
      const headers = { Authorization: `Bearer ${token}`, Accept: "application/json" };
      const [profileResponse, logResponse, publicProfileResponse] = await Promise.all([
        fetch(`${OFFICIAL_API}/players/${encoded}`, { headers }),
        fetch(`${OFFICIAL_API}/players/${encoded}/battlelog`, { headers }),
        fetch(`${BRAWLTOOLS_API}/players/${encoded}`, { headers: { Accept: "application/json", ...(process.env.BRAWLTOOLS_API_KEY ? { Authorization: `Bearer ${process.env.BRAWLTOOLS_API_KEY}` } : {}) } }).catch(() => undefined)
      ]);
      if (!logResponse.ok) throw new Error(`Official API ${logResponse.status}`);
      const officialProfile = profileResponse.ok ? await profileResponse.json() as any : null;
      const publicBody = publicProfileResponse?.ok ? await publicProfileResponse.json() as any : null;
      const rank = profileRank(officialProfile) ?? profileRank(publicBody?.data ?? publicBody);
      const body = await logResponse.json() as any;
      for (const item of body.items ?? []) {
        const battle = normalizeObserved(item, tag, maps, rank);
        if (!battle) continue;
        battle.teams.flat().forEach(player => discovered.add(player.tag));
        if (saveObservedBattle(battle)) inserted++;
      }
      markCollectorPolled(tag, 20);
    } catch {
      errors++; markCollectorPolled(tag, 60);
    }
  }
  enqueueCollectorTags([...discovered], 1);
  const rebuilt = rebuildCombinedSnapshot();
  return { requestedPlayers: batch.length, insertedBattles: inserted, discoveredPlayers: discovered.size, errors, snapshotRows: rebuilt };
}

export function aggregateOfficialObservations(): MapMeta[] {
  return aggregateObservedBattles(getObservedBattles() as ObservedBattle[]);
}

export function aggregateObservedBattles(battles: ObservedBattle[], now = Date.now()): MapMeta[] {
  const windowDays = Math.max(1, Number(process.env.META_WINDOW_DAYS ?? 35));
  const halfLifeDays = Math.max(1, Number(process.env.META_HALF_LIFE_DAYS ?? 14));
  const configuredCutoff = Date.parse(process.env.META_PATCH_CUTOFF ?? "");
  const cutoff = Math.max(now - windowDays * 864e5, Number.isFinite(configuredCutoff) ? configuredCutoff : 0);
  const mapBattles = new Map<string, number>();
  const aggregates = new Map<string, { mapId: number; mapName: string; mode: string; rank?: RankTier; brawlerId: number; wins: number; games: number }>();
  battles.forEach(battle => {
    const playedAt = Date.parse(battle.battleTime);
    if (!battle.mapId || !isRankedMode(battle.mode) || !Number.isFinite(playedAt) || playedAt < cutoff) return;
    const weight = 0.5 ** (Math.max(0, now - playedAt) / 864e5 / halfLifeDays);
    const mapKey = `${battle.mapId}|${battle.rank ?? ""}`;
    mapBattles.set(mapKey, (mapBattles.get(mapKey) ?? 0) + weight);
    battle.teams.forEach((team, teamIndex) => team.forEach(player => {
      if (!player.brawlerId) return;
      const key = `${battle.mapId}|${player.brawlerId}|${battle.rank ?? ""}`;
      const current = aggregates.get(key) ?? { mapId: battle.mapId!, mapName: battle.mapName, mode: battle.mode, rank: battle.rank, brawlerId: player.brawlerId, wins: 0, games: 0 };
      current.games += weight;
      if (battle.winner === teamIndex) current.wins += weight;
      else if (battle.winner === null) current.wins += weight * 0.5;
      aggregates.set(key, current);
    }));
  });
  return [...aggregates.values()].map(row => ({
    mapId: row.mapId, mapName: row.mapName, mode: row.mode, rank: row.rank, brawlerId: row.brawlerId,
    winRate: row.games ? row.wins / row.games * 100 : 50,
    useRate: row.games / Math.max(1, (mapBattles.get(`${row.mapId}|${row.rank ?? ""}`) ?? 1) * 6) * 100,
    sampleSize: row.games, source: "official-collector"
  }));
}

export function rebuildCombinedSnapshot() {
  const all = [...getExternalMeta(), ...aggregateOfficialObservations()];
  if (!all.length) return 0;
  const sources = [...new Set(all.flatMap(stat => stat.source?.split("+") ?? []))];
  saveSnapshot(`evidence-${Date.now()}`, "evidence-v2", sources, all);
  return all.length;
}

export function collectorStatus() {
  return { ...getCollectorStatus(), officialConfigured: Boolean(process.env.SUPERCELL_API_TOKEN) };
}
