import type { GameMap, MapMeta, RankTier, Recommendation } from "../shared/types.js";

const highRank = (rank: RankTier) => ["legendary", "masters", "pro"].includes(rank);
const brawlSource = (row: MapMeta) => row.source?.startsWith("brawltools-");

export function metaEvidence(brawlerId: number, map: GameMap, rank: RankTier, stats: MapMeta[]) {
  const bracket = highRank(rank) ? "brawltools-high" : "brawltools-low";
  const levels: Array<[Recommendation["evidenceLevel"], (row: MapMeta) => boolean]> = [
    ["exact-map", row => row.mapId === map.id],
    ["archetype-mode", row => row.archetype === map.archetype && row.mode === map.mode],
    ["mode", row => row.mode === map.mode],
    ["overall", () => true]
  ];
  for (const [baseLevel, location] of levels) {
    const located = stats.filter(row => row.brawlerId === brawlerId && location(row));
    const observations = located.filter(row => !brawlSource(row));
    const ranked = observations.filter(row => row.rank === rank);
    const unranked = observations.filter(row => !row.rank);
    const official = ranked.length ? ranked : unranked;
    const priorRows = located.filter(row => brawlSource(row) && row.source === bracket);
    if (!official.length && !priorRows.length) continue;
    const games = official.reduce((sum, row) => sum + Math.max(0, row.sampleSize), 0);
    const observedRate = games ? official.reduce((sum, row) => sum + row.winRate * Math.max(0, row.sampleSize), 0) / games : 50;
    const priorRate = priorRows.length ? priorRows.reduce((sum, row) => sum + row.winRate, 0) / priorRows.length : 50;
    const brawlWeight = priorRows.length ? (baseLevel === "exact-map" ? 20 : 8) : 0;
    const neutralWeight = baseLevel === "exact-map" ? 24 : 36;
    const winRate = (50 * neutralWeight + observedRate * games + priorRate * brawlWeight) / (neutralWeight + games + brawlWeight);
    const useRows = official.filter(row => row.useRate != null);
    const useWeight = useRows.reduce((sum, row) => sum + Math.max(0, row.sampleSize), 0);
    const useRate = useWeight ? useRows.reduce((sum, row) => sum + row.useRate! * Math.max(0, row.sampleSize), 0) / useWeight : null;
    return {
      level: ranked.length && baseLevel === "exact-map" ? "exact-map-rank" as const : baseLevel,
      winRate, useRate, sampleSize: games,
      sources: [...new Set([...official, ...priorRows].map(row => row.source).filter(Boolean))] as string[]
    };
  }
  return { level: "overall" as const, winRate: 50, useRate: null, sampleSize: 0, sources: [] as string[] };
}
