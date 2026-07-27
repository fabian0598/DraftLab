import type { DraftState, GameMap, InventoryBrawler, MapMeta, RankedMatch, Recommendation, RecommendationResponse, RankTier } from "../shared/types.js";
import { requiredPower } from "../shared/types.js";
import { matchup } from "./matchups.js";
import { buffyPenalty, buffyRequirement, missingBuffies } from "./buffies.js";
import { metaEvidence } from "./meta.js";

const synergy: Record<string, string[]> = {
  "Tank": ["Support", "Controller"],
  "Assassin": ["Controller", "Marksman"],
  "Artillery": ["Tank", "Controller"],
  "Marksman": ["Controller", "Support"],
  "Controller": ["Damage Dealer", "Tank"],
  "Support": ["Tank", "Damage Dealer"]
};

const clamp = (value: number, min = 0, max = 100) => Math.max(min, Math.min(max, value));
const round = (value: number) => Math.round(value * 10) / 10;

export function loadoutCompleteness(brawler: InventoryBrawler) {
  if (brawler.temporary) return 100;
  const requirement = buffyRequirement(brawler.id);
  const buffies = brawler.owned.buffies;
  const buffyCount = requirement?.kinds.filter(kind => buffies?.[kind]).length ?? 0;
  const maximum = 80 + (requirement ? 20 : 0);
  const score = (brawler.owned.starPower ? 30 : 0) + (brawler.owned.hypercharge ? 30 : 0)
    + (brawler.owned.gadget ? 10 : 0) + Math.min(2, brawler.owned.gears.length) * 5
    + (requirement ? buffyCount / requirement.kinds.length * 20 : 0);
  return round(score / maximum * 100);
}

function bayesianRate(wins: number, games: number, prior = 0.5, strength = 12) {
  return (wins + prior * strength) / (games + strength);
}

function personalScore(brawler: InventoryBrawler, map: GameMap, matches: RankedMatch[]) {
  const now = Date.now();
  const relevant = matches.filter(m => m.brawlerId === brawler.id);
  const weighted = (rows: RankedMatch[], prior: number, strength: number) => {
    let games = 0; let wins = 0;
    rows.forEach(m => {
      const days = Math.max(0, (now - Date.parse(m.playedAt)) / 864e5);
      const weight = Math.pow(0.5, days / 45);
      games += weight;
      if (m.result === "victory") wins += weight;
      if (m.result === "draw") wins += weight * 0.5;
    });
    return { rate: bayesianRate(wins, games, prior, strength), games };
  };
  const overall = weighted(relevant, 0.5, 16);
  const mode = weighted(relevant.filter(m => m.mode === map.mode), overall.rate, 12);
  const exact = weighted(relevant.filter(m => m.mapId === map.id), mode.rate, 8);
  const confidence = Math.min(1, (exact.games + mode.games * 0.4 + overall.games * 0.15) / 18);
  return { score: round(exact.rate * 100), games: exact.games, confidence };
}

function matchupScore(candidate: InventoryBrawler, enemies: InventoryBrawler[], map: GameMap) {
  if (!enemies.length) return 52;
  return clamp(enemies.reduce((sum, enemy) => sum + matchup(candidate, enemy, map).score, 0) / enemies.length);
}

function synergyScore(candidate: InventoryBrawler, allies: InventoryBrawler[]) {
  if (!allies.length) return 54;
  let score = 48;
  const desired = synergy[candidate.role] ?? [];
  allies.forEach(ally => {
    if (desired.some(role => ally.role.includes(role))) score += 13;
    if (ally.role === candidate.role) score -= 8;
  });
  return clamp(score);
}

function likelyReplies(candidate: InventoryBrawler, pool: InventoryBrawler[], map: GameMap, rank: RankTier, stats: MapMeta[]) {
  return pool.filter(reply => reply.id !== candidate.id).map(reply => {
    const meta = metaEvidence(reply.id, map, rank, stats);
    const priority = meta.winRate + (meta.level.startsWith("exact-map") ? 8 : 0);
    return { reply, priority };
  }).sort((a, b) => b.priority - a.priority).slice(0, 12).map(item => item.reply);
}

function earlyResilience(candidate: InventoryBrawler, pool: InventoryBrawler[], map: GameMap, rank: RankTier, stats: MapMeta[]) {
  const replies = likelyReplies(candidate, pool, map, rank, stats);
  if (!replies.length) return { score: 52, worst: undefined as InventoryBrawler | undefined, reason: "no likely reply pool is available" };
  const outcomes = replies.map(reply => ({ reply, score: matchup(candidate, reply, map).score })).sort((a, b) => a.score - b.score);
  const dangerous = outcomes.slice(0, Math.min(4, outcomes.length));
  return { score: clamp(dangerous.reduce((sum, item) => sum + item.score, 0) / dangerous.length), worst: outcomes[0].reply, reason: outcomes[0].score < 45 ? `${outcomes[0].reply.name} is a likely punish` : "no severe likely counter remains" };
}

function draftSafetyScore(candidate: InventoryBrawler, draft: DraftState, enemies: InventoryBrawler[], replyPool: InventoryBrawler[], map: GameMap, stats: MapMeta[]) {
  if (!enemies.length && draft.pickSlot === 1) {
    const detail = earlyResilience(candidate, replyPool, map, draft.rank, stats);
    return { score: detail.score, strategy: "early-safe" as const, detail };
  }
  if (enemies.length >= 2 && draft.pickSlot === 3) {
    const bestAnswer = enemies.map(enemy => ({ enemy, ...matchup(candidate, enemy, map) })).sort((a, b) => b.score - a.score)[0];
    return { score: matchupScore(candidate, enemies, map), strategy: "last-pick-counter" as const, detail: bestAnswer };
  }
  return { score: enemies.length ? matchupScore(candidate, enemies, map) : 62, strategy: "flexible" as const, detail: undefined };
}

function laneFor(map: GameMap, brawler: InventoryBrawler) {
  if (brawler.role === "Artillery") return "protected lane behind cover";
  if (brawler.role === "Marksman") return map.archetype === "open" ? "long sightline lane" : "widest available lane";
  if (["Tank", "Assassin"].includes(brawler.role)) return map.archetype === "bushy" ? "bush pressure lane" : "short cover lane";
  return map.mode === "Gem Grab" ? "mid control" : "flex lane";
}

export function recommend(
  draft: DraftState,
  profile: { brawlers: InventoryBrawler[] },
  maps: GameMap[],
  stats: MapMeta[],
  matches: RankedMatch[],
  kind: "pick" | "ban" = "pick",
  teamBrawlers: InventoryBrawler[] = profile.brawlers,
  limit = 3,
  includeIneligible = false
): RecommendationResponse {
  const map = maps.find(m => m.id === draft.mapId) ?? maps[0];
  if (!map) throw new Error("No maps available");
  const unavailable = new Set([...draft.bans, ...draft.allyPicks, ...draft.enemyPicks]);
  const threshold = requiredPower(draft.rank);
  const all = profile.brawlers;
  const eligible = (brawler: InventoryBrawler) => brawler.power >= threshold || Boolean(brawler.temporary);
  const available = all.filter(brawler => !unavailable.has(brawler.id));
  const pool = kind === "ban" ? all : available.filter(brawler => includeIneligible || eligible(brawler));
  const allies = teamBrawlers.filter(b => draft.allyPicks.includes(b.id));
  const enemies = teamBrawlers.filter(b => draft.enemyPicks.includes(b.id));
  const replyPool = [...new Map(teamBrawlers.map(brawler => [brawler.id, brawler])).values()].filter(brawler => !unavailable.has(brawler.id));

  const recommendations = pool.map(brawler => {
    const meta = metaEvidence(brawler.id, map, draft.rank, stats);
    const personal = personalScore(brawler, map, matches);
    const matchup = matchupScore(brawler, enemies, map);
    const allyFit = synergyScore(brawler, allies);
    const safetyContext = draftSafetyScore(brawler, draft, enemies, replyPool, map, stats);
    const safety = safetyContext.score;
    const loadout = brawler.owned;
    const requiredBuffies = buffyRequirement(brawler.id);
    const missingBuffieKinds = missingBuffies(brawler, requiredBuffies);
    const missingBuffiePenalty = kind === "pick" && !brawler.temporary ? buffyPenalty(brawler) : 0;
    const completeness = loadoutCompleteness(brawler);
    const personalWeight = Math.min(0.2, personal.confidence * 0.2);
    const listedAsExactMapMeta = meta.level === "exact-map" && meta.sources.some(source => source.startsWith("brawltools-"));
    let score: number;
    if (kind === "ban") {
      const threat = 100 - matchup;
      const denial = safety;
      const mapSpecificPickRate = ["exact-map-rank", "exact-map"].includes(meta.level) && meta.useRate != null ? clamp(meta.useRate * 5) : 0;
      const performanceGate = clamp((meta.winRate - 50) / 5, 0, 1);
      score = meta.winRate * 0.45 + mapSpecificPickRate * performanceGate * 0.25 + threat * 0.2 + denial * 0.1 + (listedAsExactMapMeta ? 12 * performanceGate : 0);
      const canSecure = draft.side === "A" && draft.pickSlot === 1 && (brawler.power >= threshold || draft.allyPrePicks.includes(brawler.id));
      if (canSecure) score *= 0.7;
    } else {
      const baseWeight = 1 - personalWeight;
      score = (meta.winRate * 0.35 + matchup * 0.25 + allyFit * 0.15 + safety * 0.1 + completeness * 0.05) * (baseWeight / 0.9) + personal.score * personalWeight + (listedAsExactMapMeta ? 8 : 0) - missingBuffiePenalty;
    }
    const confidence = clamp(38 + Math.log10(meta.sampleSize + 1) * 12 + personal.confidence * 14 - (meta.level === "overall" ? 15 : 0), 25, 96);
    const reasons = [
      `${round(meta.winRate)}% adjusted ${meta.level.replaceAll("-", " ")} strength`,
      safetyContext.strategy === "early-safe" ? `Early-safe: ${safetyContext.detail?.reason}` : safetyContext.strategy === "last-pick-counter" ? `Last-pick counter: ${safetyContext.detail?.reason}` : matchup >= 60 ? "Answers the visible enemy draft" : enemies.length ? "Playable into the visible matchups" : "Flexible while the enemy draft is hidden",
      personal.games >= 3 ? `${Math.round(personal.games)} weighted personal games on this map` : "Limited personal map history; global prior dominates"
    ];
    if (brawler.temporary) reasons.unshift("Season-maxed: full competitive loadout is available");
    if (listedAsExactMapMeta) reasons.unshift("Listed in the current BrawlTools top meta for this exact map");
    if (missingBuffiePenalty) reasons.push(`−${missingBuffiePenalty} for ${missingBuffieKinds.length}/3 missing Buffies`);
    if (allyFit >= 65) reasons.push("Complements the current ally roles");
    const warnings = [];
    if (meta.sampleSize < 150) warnings.push("Sparse map sample — fallback evidence used");
    if (completeness < 80) warnings.push("Owned loadout is incomplete");
    if (!brawler.temporary && requiredBuffies && missingBuffieKinds.length) warnings.push(`Missing ${missingBuffieKinds.length}/3 available Buffies: ${missingBuffieKinds.join(", ")}${kind === "pick" ? ` (−${missingBuffiePenalty} score)` : ""}`);
    if (safetyContext.strategy === "early-safe" && safetyContext.detail?.worst && safetyContext.detail.score < 45) warnings.push(`Risky blind pick: ${safetyContext.detail.worst.name} is still a likely counter`);
    if (brawler.power < threshold && kind === "ban") warnings.push(`Not personally eligible at Power ${brawler.power}`);
    if (!eligible(brawler) && kind === "pick") warnings.unshift(`Cannot play at ${draft.rank}: Power ${threshold} required`);
    return {
      brawler, eligible: kind === "ban" || eligible(brawler), score: round(score), useRate: meta.useRate == null ? null : round(meta.useRate), confidence: round(confidence), evidenceLevel: meta.level,
      breakdown: { map: round(meta.winRate), matchup: round(matchup), synergy: round(allyFit), safety: round(safety), personal: personal.score, loadout: completeness },
      reasons: reasons.slice(0, 3), warnings, role: brawler.role, lane: laneFor(map, brawler), loadout
    } satisfies Recommendation;
  }).sort((a, b) => b.score - a.score).slice(0, limit);

  return { kind, map, recommendations, eligibleCount: kind === "ban" ? pool.length : available.filter(eligible).length, generatedAt: new Date().toISOString() };
}

export const testing = { bayesianRate, personalScore, findMeta: metaEvidence, earlyResilience, likelyReplies };
