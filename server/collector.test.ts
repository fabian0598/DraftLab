import { describe, expect, it } from "vitest";
import { aggregateObservedBattles, type ObservedBattle } from "./collector.js";

const now = Date.parse("2026-07-17T12:00:00Z");
const battle = (overrides: Partial<ObservedBattle> = {}): ObservedBattle => ({
  id: "one", battleTime: new Date(now).toISOString(), mapId: 1, mapName: "Double Swoosh", mode: "Gem Grab", rank: "mythic", winner: 0,
  teams: [
    [{ tag: "#1", brawlerId: 10, brawlerName: "Meg", power: 11 }, { tag: "#2", brawlerId: 11, brawlerName: "Tara", power: 11 }, { tag: "#3", brawlerId: 12, brawlerName: "Berry", power: 11 }],
    [{ tag: "#4", brawlerId: 13, brawlerName: "Kaze", power: 11 }, { tag: "#5", brawlerId: 14, brawlerName: "Willow", power: 11 }, { tag: "#6", brawlerId: 15, brawlerName: "Trunk", power: 11 }]
  ], ...overrides
});

describe("official observation aggregation", () => {
  it("retains rank buckets and derives use rate only from observed picks", () => {
    const row = aggregateObservedBattles([battle()], now).find(item => item.brawlerId === 10)!;
    expect(row).toMatchObject({ rank: "mythic", winRate: 100, sampleSize: 1, source: "official-collector" });
    expect(row.useRate).toBeCloseTo(100 / 6);
  });

  it("drops old and non-Ranked observations", () => {
    const old = battle({ id: "old", battleTime: "2026-05-01T00:00:00Z" });
    const unsupported = battle({ id: "unsupported", mode: "Wipeout" });
    expect(aggregateObservedBattles([old, unsupported], now)).toEqual([]);
  });

  it("time-decays older samples inside the rolling window", () => {
    const older = battle({ id: "older", battleTime: new Date(now - 14 * 864e5).toISOString() });
    const row = aggregateObservedBattles([older], now).find(item => item.brawlerId === 10)!;
    expect(row.sampleSize).toBeCloseTo(0.5);
  });
});
