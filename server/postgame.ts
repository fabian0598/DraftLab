import type { BrawlerCatalogEntry, GameMap, InventoryBrawler, MapMeta, RankTier } from "../shared/types.js";
import { displayName, isRankedBattleType } from "../shared/types.js";
import { buildMatchupOverview } from "./matchups.js";
import { metaEvidence } from "./meta.js";

const SUPERCELL_API = "https://api.brawlstars.com/v1";
const BRAWLTOOLS_API = "https://api.brawltools.net";
const normalizedTag = (value: unknown) => String(value ?? "").trim().toUpperCase().replace(/^#?/, "#");

export type PostGamePlayer = { tag: string; name: string; brawlerId: number; brawlerName: string; power: number };
export type PostGameBattle = {
  source: "supercell" | "brawltools"; battleTime: string; mapId?: number; mapName: string; mode: string;
  result: "victory" | "defeat" | "draw"; duration?: number; starPlayer?: PostGamePlayer; ownTeam: number; teams: PostGamePlayer[][];
};

const toIso = (value: unknown) => {
  const text = String(value ?? "");
  const match = text.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})/);
  if (match) return `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}.000Z`;
  const parsed = Date.parse(text);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : undefined;
};

const player = (raw: any): PostGamePlayer | null => {
  const brawlerId = Number(raw?.brawler?.id);
  if (!Number.isFinite(brawlerId)) return null;
  return { tag: normalizedTag(raw.tag), name: displayName(raw.name ?? raw.tag), brawlerId, brawlerName: displayName(raw.brawler?.name), power: Number(raw.brawler?.power ?? 0) };
};

function normalizeBattle(item: any, source: PostGameBattle["source"], playerTag: string): PostGameBattle | null {
  if (!isRankedBattleType(item?.battle?.type) || !Array.isArray(item?.battle?.teams)) return null;
  const teams = item.battle.teams.map((rawTeam: any[]) => rawTeam.map(player).filter(Boolean) as PostGamePlayer[]);
  if (teams.length !== 2 || teams.some((team: PostGamePlayer[]) => team.length !== 3)) return null;
  const ownTeam = teams.findIndex((team: PostGamePlayer[]) => team.some(member => member.tag === normalizedTag(playerTag)));
  const battleTime = toIso(item.battleTime);
  if (ownTeam < 0 || !item.event?.map || !battleTime) return null;
  const result = String(item.battle.result ?? "").toLowerCase();
  if (!["victory", "defeat", "draw"].includes(result)) return null;
  return {
    source, battleTime, mapId: Number.isFinite(Number(item.event.id)) ? Number(item.event.id) : undefined,
    mapName: String(item.event.map), mode: displayName(item.event.mode ?? item.battle.mode), result: result as PostGameBattle["result"],
    duration: Number.isFinite(Number(item.battle.duration)) ? Number(item.battle.duration) : undefined,
    starPlayer: player(item.battle.starPlayer) ?? undefined, ownTeam, teams
  };
}

export function findLatestMapBattle(items: any[], map: GameMap, playerTag: string, source: PostGameBattle["source"]) {
  const ids = new Set([map.id, map.externalId].filter((id): id is number => Number.isFinite(id)));
  return items.map(item => normalizeBattle(item, source, playerTag)).filter((battle): battle is PostGameBattle => Boolean(battle))
    .filter(battle => battle.mapName.toLowerCase() === map.name.toLowerCase() || (battle.mapId != null && ids.has(battle.mapId)))
    .sort((left, right) => Date.parse(right.battleTime) - Date.parse(left.battleTime))[0];
}

const logItems = (body: any): any[] | null => {
  const value = body?.data?.items ?? body?.items ?? body?.data ?? body;
  return Array.isArray(value) ? value : null;
};

export async function fetchLatestMapBattle(
  playerTag: string, map: GameMap,
  options?: { supercellToken?: string; brawlToolsKey?: string }, request: typeof fetch = fetch
) {
  const credentials = options ?? { supercellToken: process.env.SUPERCELL_API_TOKEN, brawlToolsKey: process.env.BRAWLTOOLS_API_KEY };
  const encoded = encodeURIComponent(normalizedTag(playerTag));
  const checked: PostGameBattle["source"][] = []; const errors: string[] = [];
  const tryProvider = async (source: PostGameBattle["source"], url: string, headers: Record<string, string>) => {
    checked.push(source);
    try {
      const response = await request(url, { headers, signal: AbortSignal.timeout(12_000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const items = logItems(await response.json());
      if (!items) throw new Error("invalid battle-log response");
      return findLatestMapBattle(items, map, playerTag, source);
    } catch (error) { errors.push(`${source === "supercell" ? "Supercell" : "BrawlTools"}: ${error instanceof Error ? error.message : String(error)}`); }
  };
  if (credentials.supercellToken) {
    const battle = await tryProvider("supercell", `${SUPERCELL_API}/players/${encoded}/battlelog`, { Accept: "application/json", Authorization: `Bearer ${credentials.supercellToken}` });
    if (battle) return { battle, checked, errors };
  }
  const battle = await tryProvider("brawltools", `${BRAWLTOOLS_API}/players/${encoded}/battlelog?limit=25`, { Accept: "application/json", ...(credentials.brawlToolsKey ? { Authorization: `Bearer ${credentials.brawlToolsKey}` } : {}) });
  return { battle, checked, errors };
}

const inventory = (member: PostGamePlayer, catalog: Map<number, BrawlerCatalogEntry | InventoryBrawler>): InventoryBrawler => ({
  id: member.brawlerId, name: member.brawlerName, power: member.power, trophies: 0, prestige: 0,
  role: catalog.get(member.brawlerId)?.role ?? "Damage Dealer", owned: { gears: [] }
});

export function analyzePostGame(battle: PostGameBattle, map: GameMap, catalogRows: Array<BrawlerCatalogEntry | InventoryBrawler>, stats: MapMeta[], rank: RankTier) {
  const catalog = new Map(catalogRows.map(row => [row.id, row]));
  const allies = battle.teams[battle.ownTeam].map(member => inventory(member, catalog));
  const enemies = battle.teams[1 - battle.ownTeam].map(member => inventory(member, catalog));
  const overview = buildMatchupOverview(allies, enemies, map, stats, rank);
  const winRates = { allies: allies.map(brawler => metaEvidence(brawler.id, map, rank, stats).winRate), enemies: enemies.map(brawler => metaEvidence(brawler.id, map, rank, stats).winRate) };
  const expected = overview.verdict === "advantage" ? "Your picks had the stronger composition on paper." : overview.verdict === "disadvantage" ? "The opposing picks had the stronger composition on paper." : "The compositions were close on paper.";
  const outcome = battle.result === "victory"
    ? overview.verdict === "disadvantage" ? "You won despite the draft disadvantage." : overview.verdict === "advantage" ? "The result matched the draft advantage." : "You converted an even draft into a win."
    : battle.result === "defeat"
      ? overview.verdict === "advantage" ? "The loss was not explained by the picks alone." : overview.verdict === "disadvantage" ? "The result matched the difficult draft." : "The picks were even, so the result likely came from play or objective control."
      : "The draw fits a closely contested composition.";
  return { battle, allies, enemies, overview, winRates, summary: `${expected} ${outcome}`, takeaway: battle.result === "defeat" ? overview.risks[0] : overview.winConditions[2] };
}
