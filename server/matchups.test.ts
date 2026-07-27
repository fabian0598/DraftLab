import { describe, expect, it } from "vitest";
import { buildMatchupOverview, matchup } from "./matchups.js";
import { seedBrawlers, seedMaps } from "./seed.js";

describe("curated matchup model", () => {
  it("recognizes an explicit counter rule", () => {
    const surge = seedBrawlers.find(brawler => brawler.name === "Surge")!;
    const mortis = seedBrawlers.find(brawler => brawler.name === "Mortis")!;
    expect(matchup(surge, mortis, seedMaps[0])).toMatchObject({ score: 72 });
  });

  it("falls back to role and map context when no specific rule exists", () => {
    const piper = seedBrawlers.find(brawler => brawler.name === "Piper")!;
    const nita = seedBrawlers.find(brawler => brawler.name === "Nita")!;
    expect(matchup(piper, nita, { ...seedMaps[0], archetype: "open" })).toMatchObject({ score: 54 });
  });

  it("builds a complete three-versus-three overview", () => {
    const overview = buildMatchupOverview(seedBrawlers.slice(0, 3), seedBrawlers.slice(3, 6), seedMaps[0], [
      { mapId: seedMaps[0].id, brawlerId: seedBrawlers[0].id, winRate: 61, useRate: 8, sampleSize: 500 },
      { mapId: seedMaps[0].id, brawlerId: seedBrawlers[3].id, winRate: 44, useRate: 8, sampleSize: 500 }
    ]);
    expect(overview.cells).toHaveLength(9);
    expect(overview.allyScore + overview.enemyScore).toBe(100);
    expect(overview.breakdown.meta.ally).toBeGreaterThan(overview.breakdown.meta.enemy);
    expect(overview.allyScore).toBeGreaterThan(50);
    expect(overview.cells.some(cell => cell.score !== 50)).toBe(true);
    expect(overview.preferredMatchups).toHaveLength(3);
    expect(overview.winConditions).toHaveLength(3);
    expect(overview.biggestThreat.enemyName).toBeTruthy();
    expect(overview.confidence).toBeGreaterThanOrEqual(35);
    expect(["advantage", "even", "disadvantage"]).toContain(overview.verdict);
  });
});
