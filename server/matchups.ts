import type { GameMap, InventoryBrawler, MapMeta, MatchupOverview, RankTier } from "../shared/types.js";
import { metaEvidence } from "./meta.js";

type Rule = { attacker: string; defender: string; score: number; reason: string; archetypes?: GameMap["archetype"][] };

// These are deliberately small, reviewable competitive rules. They complement
// map meta and can be extended or replaced with matchup telemetry later.
const rules: Rule[] = [
  { attacker: "Surge", defender: "Mortis", score: 72, reason: "keeps Mortis at range and punishes commits" },
  { attacker: "Shelly", defender: "Tank", score: 72, reason: "burst denies close-range engages" },
  { attacker: "Colette", defender: "Tank", score: 74, reason: "percentage damage melts high-health targets" },
  { attacker: "Gale", defender: "Assassin", score: 70, reason: "knockback disrupts dive timing" },
  { attacker: "Mortis", defender: "Artillery", score: 72, reason: "can close distance on vulnerable throwers" },
  { attacker: "Edgar", defender: "Artillery", score: 70, reason: "jump access pressures protected throwers" },
  { attacker: "Brock", defender: "Controller", score: 65, reason: "range and wall break open control positions", archetypes: ["walled", "laned"] },
  { attacker: "Piper", defender: "Controller", score: 64, reason: "wins long sightlines before control is established", archetypes: ["open", "laned"] }
];

const roleCounters: Record<string, string[]> = {
  Tank: ["Colette", "Gale", "Shelly", "Spike", "Griff"],
  Assassin: ["Shelly", "Gale", "Surge", "Otis", "Cordelius"],
  Artillery: ["Mortis", "Edgar", "Mico", "Leon"],
  Marksman: ["Mortis", "Leon", "Edgar", "Nani"],
  Controller: ["Brock", "Piper", "Mandy", "Belle"],
  Support: ["Crow", "Leon", "Mortis"]
};

export function matchup(candidate: InventoryBrawler, enemy: InventoryBrawler, map: GameMap) {
  const exact = rules.find(rule => rule.attacker === candidate.name && (rule.defender === enemy.name || rule.defender === enemy.role) && (!rule.archetypes || rule.archetypes.includes(map.archetype)));
  if (exact) return { score: exact.score, reason: exact.reason };
  let score = 50;
  if ((roleCounters[enemy.role] ?? []).includes(candidate.name)) score += 15;
  if ((roleCounters[candidate.role] ?? []).includes(enemy.name)) score -= 13;
  if (map.archetype === "open" && candidate.role === "Marksman") score += 4;
  if (map.archetype === "walled" && candidate.role === "Artillery") score += 4;
  return { score: Math.max(0, Math.min(100, score)), reason: score >= 60 ? `answers ${enemy.name}'s role` : score <= 40 ? `can be pressured by ${enemy.name}` : `neutral into ${enemy.name}` };
}

const complementaryRoles: Record<string, string[]> = {
  Tank: ["Support", "Controller"], Assassin: ["Controller", "Marksman"], Artillery: ["Tank", "Controller"],
  Marksman: ["Controller", "Support"], Controller: ["Damage Dealer", "Tank"], Support: ["Tank", "Damage Dealer"],
  "Damage Dealer": ["Controller", "Support", "Tank"]
};

const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
const rounded = (value: number) => Math.round(value * 10) / 10;
const clamped = (value: number, min = 0, max = 100) => Math.max(min, Math.min(max, value));
const permutations = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];

const objectivePlans: Record<string, string> = {
  "Gem Grab": "Secure mid control first; keep the gem carrier out of the most volatile lane.",
  "Brawl Ball": "Win one lane before committing to the ball; stagger pressure instead of diving together.",
  Bounty: "Protect the lead and value clean eliminations over low-percentage chases.",
  Heist: "Confirm who defends before sending damage onto the safe; do not lose the base race by accident.",
  "Hot Zone": "Prioritize zone uptime after winning a lane; avoid chasing enemies away from the objective.",
  Knockout: "Preserve health and ammunition early; collapse together after the first clear advantage."
};

function metaFor(brawlerId: number, map: GameMap, rank: RankTier, stats: MapMeta[]) {
  const evidence = metaEvidence(brawlerId, map, rank, stats);
  return { rate: evidence.winRate, sample: evidence.sampleSize, level: evidence.sources.length ? evidence.level : "no map data" };
}

function teamSynergy(team: InventoryBrawler[]) {
  let score = 50;
  for (let left = 0; left < team.length; left++) for (let right = left + 1; right < team.length; right++) {
    const a = team[left]; const b = team[right];
    const complements = (complementaryRoles[a.role] ?? []).includes(b.role) || (complementaryRoles[b.role] ?? []).includes(a.role);
    if (complements) score += 6;
    if (a.role === b.role) score -= 5;
  }
  score += Math.max(0, new Set(team.map(brawler => brawler.role)).size - 1) * 2;
  return clamped(score, 30, 70);
}

export function buildMatchupOverview(allies: InventoryBrawler[], enemies: InventoryBrawler[], map: GameMap, stats: MapMeta[] = [], rank: RankTier = "mythic"): MatchupOverview {
  const allyMetaRows = allies.map(brawler => metaFor(brawler.id, map, rank, stats));
  const enemyMetaRows = enemies.map(brawler => metaFor(brawler.id, map, rank, stats));
  const allyMeta = average(allyMetaRows.map(row => row.rate));
  const enemyMeta = average(enemyMetaRows.map(row => row.rate));
  const cells = allies.flatMap((ally, allyIndex) => enemies.map((enemy, enemyIndex) => {
    const forward = matchup(ally, enemy, map).score;
    const reverse = matchup(enemy, ally, map).score;
    const directEdge = (forward + (100 - reverse)) / 2;
    const metaEdge = 50 + (allyMetaRows[allyIndex].rate - enemyMetaRows[enemyIndex].rate) / 2;
    const score = Math.round(clamped(directEdge * 0.7 + metaEdge * 0.3));
    const reason = Math.abs(directEdge - 50) >= 5 ? matchup(ally, enemy, map).reason : `${rounded(allyMetaRows[allyIndex].rate)}% vs ${rounded(enemyMetaRows[enemyIndex].rate)}% adjusted map meta`;
    return { allyId: ally.id, enemyId: enemy.id, score, reason };
  }));
  const allyMatchup = average(cells.map(cell => cell.score));
  const enemyMatchup = 100 - allyMatchup;
  const allySynergy = teamSynergy(allies);
  const enemySynergy = teamSynergy(enemies);
  const allyStrength = allyMeta * 0.45 + allyMatchup * 0.35 + allySynergy * 0.2;
  const enemyStrength = enemyMeta * 0.45 + enemyMatchup * 0.35 + enemySynergy * 0.2;
  const allyScore = Math.round(100 / (1 + Math.exp(-(allyStrength - enemyStrength) / 10)));
  const exactRows = [...allyMetaRows, ...enemyMetaRows].filter(row => row.level.startsWith("exact-map"));
  const averageSample = average([...allyMetaRows, ...enemyMetaRows].map(row => row.sample));
  const confidence = Math.round(clamped(35 + exactRows.length / 6 * 35 + Math.log10(averageSample + 1) * 6, 35, 90));
  const preferredPermutation = permutations.map(permutation => ({
    permutation,
    score: permutation.reduce((sum, enemyIndex, allyIndex) => sum + (cells.find(cell => cell.allyId === allies[allyIndex].id && cell.enemyId === enemies[enemyIndex].id)?.score ?? 50), 0)
  })).sort((left, right) => right.score - left.score)[0].permutation;
  const withNames = (cell: MatchupOverview["cells"][number]) => ({
    ...cell,
    allyName: allies.find(brawler => brawler.id === cell.allyId)?.name ?? "Unknown",
    enemyName: enemies.find(brawler => brawler.id === cell.enemyId)?.name ?? "Unknown"
  });
  const preferredMatchups = allies.map((ally, allyIndex) => withNames(cells.find(cell => cell.allyId === ally.id && cell.enemyId === enemies[preferredPermutation[allyIndex]].id)!));
  const bestAdvantage = withNames([...cells].sort((left, right) => right.score - left.score)[0]);
  const threatRows = enemies.map(enemy => {
    const answers = cells.filter(cell => cell.enemyId === enemy.id).sort((left, right) => right.score - left.score);
    return { enemy, average: average(answers.map(cell => cell.score)), bestAnswer: answers[0] };
  }).sort((left, right) => left.average - right.average);
  const biggestThreat = withNames(threatRows[0].bestAnswer);
  const repeatedAllyRole = [...new Set(allies.map(brawler => brawler.role))].find(role => allies.filter(brawler => brawler.role === role).length > 1);
  const winConditions = [
    objectivePlans[map.mode] ?? "Win lanes before committing resources to the objective.",
    map.archetype === "open" ? "Preserve long sightlines and avoid giving the enemy free cover to close distance." : map.archetype === "bushy" ? "Check bushes safely and establish vision before rotating." : map.archetype === "walled" || map.archetype === "thrower" ? "Use cover deliberately; only break walls when it improves your team’s lanes." : "Hold separate lanes until one matchup creates a clear rotation.",
    `Try to put ${bestAdvantage.allyName} into ${bestAdvantage.enemyName}; this is your clearest pressure point.`
  ];
  const risks = [
    `${biggestThreat.enemyName} is the hardest enemy to contain; prefer ${biggestThreat.allyName} as the first answer.`,
    ...(allyMeta + 1 < enemyMeta ? ["Their picks have the stronger map-meta baseline, so avoid equal trades and play around your best matchup."] : []),
    ...(allySynergy + 3 < enemySynergy ? ["Their composition has stronger role coverage; avoid isolated fights and coordinate pressure."] : []),
    ...(repeatedAllyRole ? [`You have overlapping ${repeatedAllyRole} roles, so clarify lanes and avoid competing for the same space.`] : []),
    ...(confidence < 60 ? ["Evidence is limited; treat the forecast as directional rather than precise."] : [])
  ].slice(0, 3);
  return {
    map,
    allyScore,
    enemyScore: 100 - allyScore,
    verdict: allyScore >= 55 ? "advantage" : allyScore <= 45 ? "disadvantage" : "even",
    confidence,
    evidence: exactRows.length === 6 ? "Exact-map meta for all six picks" : exactRows.length ? `Exact-map meta for ${exactRows.length}/6 picks; fallback data for the rest` : "Map-type, mode, or overall fallback data",
    breakdown: {
      meta: { ally: rounded(allyMeta), enemy: rounded(enemyMeta) },
      matchup: { ally: rounded(allyMatchup), enemy: rounded(enemyMatchup) },
      synergy: { ally: rounded(allySynergy), enemy: rounded(enemySynergy) }
    },
    preferredMatchups,
    biggestThreat,
    bestAdvantage,
    winConditions,
    risks,
    cells
  };
}

export const matchupRules = rules;
