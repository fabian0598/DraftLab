import type { AnalyticsOverview, ImprovementInsight, RankedMatch } from "../shared/types.js";

export interface AnalyticsFilters { days?: number; rank?: string; mode?: string; mapId?: number; brawlerId?: number; pickSlot?: number }

export function filterMatches(matches: RankedMatch[], filters: AnalyticsFilters) {
  const cutoff = filters.days ? Date.now() - filters.days * 864e5 : 0;
  return matches.filter(m => (!cutoff || Date.parse(m.playedAt) >= cutoff)
    && (!filters.rank || m.rank === filters.rank)
    && (!filters.mode || m.mode === filters.mode)
    && (!filters.mapId || m.mapId === filters.mapId)
    && (!filters.brawlerId || m.brawlerId === filters.brawlerId)
    && (!filters.pickSlot || m.pickSlot === filters.pickSlot));
}

const rate = (rows: RankedMatch[]) => rows.length ? rows.filter(m => m.result === "victory").length / rows.length : 0;

export function overview(matches: RankedMatch[]): AnalyticsOverview {
  const wins = matches.filter(m => m.result === "victory").length;
  const p = matches.length ? wins / matches.length : 0;
  const z = 1.96;
  const denominator = 1 + z * z / Math.max(1, matches.length);
  const center = (p + z * z / (2 * Math.max(1, matches.length))) / denominator;
  const margin = z * Math.sqrt((p * (1 - p) + z * z / (4 * Math.max(1, matches.length))) / Math.max(1, matches.length)) / denominator;
  const recent = matches.slice(0, Math.ceil(matches.length / 2));
  const older = matches.slice(Math.ceil(matches.length / 2));
  let current = 0; let longest = 0; let run = 0;
  matches.slice().reverse().forEach(m => { run = m.result === "victory" ? run + 1 : 0; longest = Math.max(longest, run); });
  for (const m of matches) { if (m.result !== "victory") break; current += 1; }
  const grouped = new Map<string, number>();
  matches.forEach(m => grouped.set(m.brawlerName, (grouped.get(m.brawlerName) ?? 0) + 1));
  const most = [...grouped].sort((a, b) => b[1] - a[1])[0];
  const decisionRows = matches.filter(m => m.recommendationFollowed !== undefined);
  const followed = decisionRows.filter(m => m.recommendationFollowed);
  const overridden = decisionRows.filter(m => !m.recommendationFollowed);
  return {
    games: matches.length, wins, winRate: p * 100,
    confidenceLow: Math.max(0, center - margin) * 100, confidenceHigh: Math.min(1, center + margin) * 100,
    trend: (rate(recent) - rate(older)) * 100, currentStreak: current, longestStreak: longest,
    followRate: decisionRows.length ? followed.length / decisionRows.length * 100 : 0,
    followedWinRate: rate(followed) * 100, overriddenWinRate: rate(overridden) * 100,
    mostPlayed: most ? { name: most[0], games: most[1] } : undefined
  };
}

export function groupPerformance(matches: RankedMatch[], key: "map" | "brawler") {
  const groups = new Map<string, RankedMatch[]>();
  matches.forEach(m => {
    const id = key === "map" ? `${m.mapId}|${m.mapName}` : `${m.brawlerId}|${m.brawlerName}`;
    groups.set(id, [...(groups.get(id) ?? []), m]);
  });
  return [...groups.entries()].map(([id, rows]) => {
    const [numericId, name] = id.split("|");
    return { id: Number(numericId), name, games: rows.length, wins: rows.filter(r => r.result === "victory").length, winRate: rate(rows) * 100 };
  }).sort((a, b) => b.games - a.games);
}

export function improvements(matches: RankedMatch[]): ImprovementInsight[] {
  const groups = new Map<string, RankedMatch[]>();
  matches.forEach(m => {
    const key = `${m.mapId}|${m.mapName}|${m.brawlerId}|${m.brawlerName}`;
    groups.set(key, [...(groups.get(key) ?? []), m]);
  });
  const global = rate(matches) * 100 || 50;
  return [...groups.entries()].map(([key, rows]) => {
    const [, mapName, , brawlerName] = key.split("|");
    const winRate = rate(rows) * 100;
    const baseline = Math.max(48, global);
    const lost = Math.max(0, rows.length * (baseline - winRate) / 100);
    return {
      mapName, brawlerName, games: rows.length, winRate, baseline, estimatedLostWins: lost,
      type: rows.length < 5 ? "insufficient-evidence" : winRate < baseline - 8 ? "needs-practice" : "bad-matchup",
      suggestion: rows.length < 5 ? "Collect more matches before changing your pool." : winRate < baseline - 8 ? `Practice an alternative ${brawlerName} matchup or choose a safer fallback on ${mapName}.` : "Review enemy drafts before attributing this result to mechanics."
    } satisfies ImprovementInsight;
  }).sort((a, b) => b.estimatedLostWins - a.estimatedLostWins).slice(0, 8);
}

export function calibration(matches: RankedMatch[]) {
  const buckets = [50, 60, 70, 80, 90].map(start => {
    const rows = matches.filter(m => (m.predictedConfidence ?? -1) >= start && (m.predictedConfidence ?? -1) < start + 10);
    return { bucket: `${start}–${start + 9}%`, predicted: start + 5, actual: rate(rows) * 100, games: rows.length };
  });
  return buckets.filter(b => b.games);
}
