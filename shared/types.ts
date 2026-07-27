export type RankTier = "bronze" | "silver" | "gold" | "diamond" | "mythic" | "legendary" | "masters" | "pro";
export type DraftFormat = "all-pick" | "ban-all-pick" | "ban-turn-pick";
export type DraftPhase = "setup" | "ban" | "pick" | "equipment" | "complete";
export type TeamSide = "A" | "B";
export type MapArchetype = "open" | "bushy" | "walled" | "laned" | "thrower" | "close" | "mixed";

export const RANK_TIERS: RankTier[] = ["bronze", "silver", "gold", "diamond", "mythic", "legendary", "masters", "pro"];
export const RANKED_MODES = ["Gem Grab", "Brawl Ball", "Bounty", "Heist", "Hot Zone", "Knockout"] as const;
export const isRankedMode = (mode: unknown) => RANKED_MODES.some(candidate => candidate.toLowerCase() === String(mode ?? "").trim().toLowerCase());
export const isRankedBattleType = (type: unknown) => ["ranked", "soloranked", "teamranked", "powermatch"].includes(String(type ?? "").trim().toLowerCase().replaceAll("_", ""));
export const brawlerImageUrl = (id: number) => `https://cdn.brawltools.net/brawlers/emoji/${id}.png`;
export const safeText = (value: unknown) => String(value ?? "")
  .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, " ")
  .replace(/\s+/g, " ")
  .trim();
export const displayName = (value: unknown) => safeText(value).replace(/([a-z])([A-Z])/g, "$1 $2").toLocaleLowerCase("en").replace(/\b[\p{L}\p{N}]/gu, character => character.toLocaleUpperCase("en"));
export const highestRankTier = (ranks: Array<RankTier | undefined>, fallback: RankTier = "mythic") => {
  const known = ranks.filter((rank): rank is RankTier => Boolean(rank));
  return known.reduce((highest, rank) => RANK_TIERS.indexOf(rank) > RANK_TIERS.indexOf(highest) ? rank : highest, known[0] ?? fallback);
};

export interface EquipmentItem { id: number; name: string }
export interface OwnedLoadout {
  gadget?: EquipmentItem;
  starPower?: EquipmentItem;
  gears: EquipmentItem[];
  hypercharge?: EquipmentItem;
  buffies?: { gadget: boolean; starPower: boolean; hypercharge: boolean };
}

export interface InventoryBrawler {
  id: number;
  name: string;
  power: number;
  trophies: number;
  prestige: number;
  imageUrl?: string;
  role: string;
  temporary?: boolean;
  owned: OwnedLoadout;
}

export interface BrawlerCatalogEntry {
  id: number;
  name: string;
  role: string;
  imageUrl?: string;
}

export interface PlayerProfile {
  tag: string;
  name: string;
  trophies: number;
  currentRank?: RankTier;
  rankedRankName?: string;
  rankedElo?: number;
  brawlers: InventoryBrawler[];
  syncedAt: string;
  source: "supercell" | "brawltools" | "demo";
}

export interface SavedPlayer {
  tag: string;
  name: string;
  lastUsed: string;
}

export interface GameMap {
  id: number;
  externalId?: number;
  name: string;
  mode: string;
  imageUrl?: string;
  archetype: MapArchetype;
  ranked: boolean;
}

export interface MapMeta {
  mapId?: number;
  mapName?: string;
  mode?: string;
  archetype?: MapArchetype;
  rank?: RankTier;
  brawlerId: number;
  winRate: number;
  useRate: number | null;
  sampleSize: number;
  source?: string;
}

export interface MetaSnapshot {
  id: string;
  generatedAt: string;
  patchVersion: string;
  sources: string[];
  maps: GameMap[];
  stats: MapMeta[];
  stale: boolean;
}

export interface DraftState {
  rank: RankTier;
  mapId: number;
  side: TeamSide;
  pickSlot: 1 | 2 | 3;
  phase: DraftPhase;
  bans: number[];
  allyPicks: number[];
  enemyPicks: number[];
  allyPrePicks: number[];
  /** Player tags assigned to ally queue slots 1–3; an empty value is an unknown teammate. */
  allyQueue?: string[];
}

export interface ScoreBreakdown {
  map: number;
  matchup: number;
  synergy: number;
  safety: number;
  personal: number;
  loadout: number;
}

export interface Recommendation {
  brawler: InventoryBrawler;
  eligible: boolean;
  score: number;
  useRate: number | null;
  confidence: number;
  evidenceLevel: "exact-map-rank" | "exact-map" | "archetype-mode" | "mode" | "overall";
  breakdown: ScoreBreakdown;
  reasons: string[];
  warnings: string[];
  role: string;
  lane: string;
  loadout: OwnedLoadout;
}

export interface RecommendationResponse {
  kind: "pick" | "ban";
  map: GameMap;
  recommendations: Recommendation[];
  eligibleCount: number;
  generatedAt: string;
}

export interface MatchupCell {
  allyId: number;
  enemyId: number;
  score: number;
  reason: string;
}

export interface MatchupHighlight extends MatchupCell {
  allyName: string;
  enemyName: string;
}

export interface MatchupOverview {
  map: GameMap;
  allyScore: number;
  enemyScore: number;
  verdict: "advantage" | "even" | "disadvantage";
  confidence: number;
  evidence: string;
  breakdown: {
    meta: { ally: number; enemy: number };
    matchup: { ally: number; enemy: number };
    synergy: { ally: number; enemy: number };
  };
  preferredMatchups: MatchupHighlight[];
  biggestThreat: MatchupHighlight;
  bestAdvantage: MatchupHighlight;
  winConditions: string[];
  risks: string[];
  cells: MatchupCell[];
}

export interface RankedMatch {
  id: string;
  playedAt: string;
  mapId: number;
  mapName: string;
  mode: string;
  rank?: RankTier;
  brawlerId: number;
  brawlerName: string;
  result: "victory" | "defeat" | "draw";
  duration?: number;
  starPlayer?: boolean;
  pickSlot?: number;
  recommendationFollowed?: boolean;
  predictedConfidence?: number;
  notes?: string;
}

export interface AnalyticsOverview {
  games: number;
  wins: number;
  winRate: number;
  confidenceLow: number;
  confidenceHigh: number;
  trend: number;
  currentStreak: number;
  longestStreak: number;
  followRate: number;
  followedWinRate: number;
  overriddenWinRate: number;
  mostPlayed?: { name: string; games: number };
}

export interface ImprovementInsight {
  mapName: string;
  brawlerName: string;
  games: number;
  winRate: number;
  baseline: number;
  estimatedLostWins: number;
  type: "needs-practice" | "bad-matchup" | "weak-loadout" | "insufficient-evidence";
  suggestion: string;
}

export const rankFormat = (rank: RankTier): DraftFormat => {
  if (["bronze", "silver", "gold"].includes(rank)) return "all-pick";
  if (rank === "diamond") return "ban-all-pick";
  return "ban-turn-pick";
};

export const requiredPower = (rank: RankTier) => ["mythic", "legendary", "masters", "pro"].includes(rank) ? 11 : 9;

export const rankTierFromName = (value: unknown): RankTier | undefined => {
  const normalized = String(value ?? "").trim().toLowerCase();
  return RANK_TIERS.find(rank => normalized.startsWith(rank));
};
