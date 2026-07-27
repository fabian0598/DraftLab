import { describe, expect, it } from "vitest";
import type { DraftState, RankedMatch } from "../shared/types.js";
import { loadoutCompleteness, recommend, testing } from "./scoring.js";
import { seedBrawlers, seedMaps, seedStats } from "./seed.js";

const draft: DraftState = { rank: "mythic", mapId: seedMaps[0].id, side: "A", pickSlot: 1, phase: "pick", bans: [], allyPicks: [], enemyPicks: [], allyPrePicks: [] };

describe("recommendation engine", () => {
  it("can return a full ranked table for terminal filtering", () => {
    const result = recommend(draft, { brawlers: seedBrawlers }, seedMaps, seedStats, [], "ban", seedBrawlers, 999);
    expect(result.recommendations).toHaveLength(seedBrawlers.length);
  });

  it("weights star power and hypercharge above gears in loadout completeness", () => {
    const base = structuredClone(seedBrawlers[0]);
    const withoutGear = { ...base, owned: { ...base.owned, gears: [] } };
    const withoutHyper = { ...base, owned: { ...base.owned, hypercharge: undefined } };
    expect(loadoutCompleteness(withoutGear)).toBeGreaterThan(loadoutCompleteness(withoutHyper));
  });

  it("treats season-maxed brawlers as fully equipped", () => {
    const brawler = { ...structuredClone(seedBrawlers[0]), power: 1, temporary: true, owned: { gears: [] } };
    const result = recommend(draft, { brawlers: [brawler] }, seedMaps, seedStats, []);
    expect(loadoutCompleteness(brawler)).toBe(100);
    expect(result.recommendations[0].breakdown.loadout).toBe(100);
    expect(result.recommendations[0].warnings.join(" ")).not.toMatch(/loadout|Buffies/i);
  });

  it("enforces Power 11 eligibility at Mythic", () => {
    const result = recommend(draft, { brawlers: seedBrawlers }, seedMaps, seedStats, []);
    expect(result.eligibleCount).toBe(seedBrawlers.filter(b => b.power >= 11).length);
    expect(result.recommendations.every(r => r.brawler.power >= 11)).toBe(true);
  });

  it("can include lower-power brawlers as visibly ineligible terminal rows", () => {
    const result = recommend(draft, { brawlers: seedBrawlers }, seedMaps, seedStats, [], "pick", seedBrawlers, 999, true);
    const locked = result.recommendations.filter(item => !item.eligible);
    expect(result.recommendations).toHaveLength(seedBrawlers.length);
    expect(locked.length).toBeGreaterThan(0);
    expect(locked.every(item => item.brawler.power < 11 && item.warnings[0].includes("Power 11 required"))).toBe(true);
  });

  it("excludes bans and existing picks", () => {
    const initial = recommend(draft, { brawlers: seedBrawlers }, seedMaps, seedStats, []);
    const blocked = initial.recommendations[0].brawler.id;
    const result = recommend({ ...draft, bans: [blocked] }, { brawlers: seedBrawlers }, seedMaps, seedStats, []);
    expect(result.recommendations.some(r => r.brawler.id === blocked)).toBe(false);
  });

  it("prefers exact map evidence over generic evidence", () => {
    const brawler = seedBrawlers[1];
    const meta = testing.findMeta(brawler.id, seedMaps[0], "mythic", [
      { brawlerId: brawler.id, winRate: 70, useRate: 10, sampleSize: 1000 },
      { mapId: seedMaps[0].id, brawlerId: brawler.id, winRate: 55, useRate: 8, sampleSize: 500 }
    ]);
    expect(meta.level).toBe("exact-map");
  });

  it("prioritizes a BrawlTools exact-map top-meta entry over biased cross-map fallback", () => {
    const [exact, generic] = [seedBrawlers[1], seedBrawlers[2]];
    const result = recommend(draft, { brawlers: [exact, generic] }, seedMaps, [
      { mapId: seedMaps[0].id, brawlerId: exact.id, winRate: 61, useRate: null, sampleSize: 0, source: "brawltools-low" },
      { mapId: seedMaps[1].id, brawlerId: generic.id, winRate: 66, useRate: null, sampleSize: 0, source: "brawltools-low" },
      { mapId: seedMaps[2].id, brawlerId: generic.id, winRate: 66, useRate: null, sampleSize: 0, source: "brawltools-low" }
    ], []);
    expect(result.recommendations[0].brawler.id).toBe(exact.id);
    expect(result.recommendations[0].reasons).toContain("Listed in the current BrawlTools top meta for this exact map");
  });

  it("does not let a global pick-rate estimate displace an exact-map BrawlTools ban", () => {
    const [exact, generic] = [seedBrawlers[1], seedBrawlers[2]];
    const result = recommend(draft, { brawlers: [exact, generic] }, seedMaps, [
      { mapId: seedMaps[0].id, brawlerId: exact.id, winRate: 61, useRate: null, sampleSize: 0, source: "brawltools-low" },
      { mapId: seedMaps[1].id, brawlerId: generic.id, winRate: 75, useRate: 90, sampleSize: 5, source: "official-collector" }
    ], [], "ban");
    expect(result.recommendations[0].brawler.id).toBe(exact.id);
  });

  it("does not turn a popular losing brawler into a high-priority ban", () => {
    const [loser, winner] = [seedBrawlers[1], seedBrawlers[2]];
    const result = recommend({ ...draft, side: "B", pickSlot: 2 }, { brawlers: [loser, winner] }, seedMaps, [
      { mapId: seedMaps[0].id, rank: "mythic", brawlerId: loser.id, winRate: 40, useRate: 20, sampleSize: 10_000, source: "official-collector" },
      { mapId: seedMaps[0].id, rank: "mythic", brawlerId: winner.id, winRate: 55, useRate: 1, sampleSize: 10_000, source: "official-collector" }
    ], [], "ban", [loser, winner], 999);
    expect(result.recommendations.map(item => item.brawler.id)).toEqual([winner.id, loser.id]);
  });

  it("shrinks tiny personal samples toward the prior", () => {
    expect(testing.bayesianRate(2, 2, 0.5, 12)).toBeLessThan(0.6);
    expect(testing.bayesianRate(60, 100, 0.5, 12)).toBeGreaterThan(0.58);
  });

  it("weights recent personal map results", () => {
    const brawler = seedBrawlers[1];
    const matches: RankedMatch[] = [
      { id: "recent", playedAt: new Date().toISOString(), mapId: seedMaps[0].id, mapName: seedMaps[0].name, mode: seedMaps[0].mode, brawlerId: brawler.id, brawlerName: brawler.name, result: "victory" },
      { id: "old", playedAt: new Date(Date.now() - 365 * 864e5).toISOString(), mapId: seedMaps[0].id, mapName: seedMaps[0].name, mode: seedMaps[0].mode, brawlerId: brawler.id, brawlerName: brawler.name, result: "defeat" }
    ];
    expect(testing.personalScore(brawler, seedMaps[0], matches).score).toBeGreaterThan(50);
  });

  it("reduces first-pick bans that the player can secure", () => {
    const first = recommend(draft, { brawlers: seedBrawlers }, seedMaps, seedStats, [], "ban");
    const last = recommend({ ...draft, side: "B" }, { brawlers: seedBrawlers }, seedMaps, seedStats, [], "ban");
    expect(Math.max(...last.recommendations.map(r => r.score))).toBeGreaterThan(Math.max(...first.recommendations.map(r => r.score)));
  });
});
