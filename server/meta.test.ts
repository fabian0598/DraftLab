import { describe, expect, it } from "vitest";
import type { GameMap, MapMeta } from "../shared/types.js";
import { metaEvidence } from "./meta.js";

const map: GameMap = { id: 1, name: "Double Swoosh", mode: "Gem Grab", archetype: "bushy", ranked: true };
const stats: MapMeta[] = [
  { mapId: 1, brawlerId: 10, winRate: 60, useRate: null, sampleSize: 0, source: "brawltools-low" },
  { mapId: 1, brawlerId: 10, winRate: 40, useRate: null, sampleSize: 0, source: "brawltools-high" }
];

describe("source-aware meta evidence", () => {
  it("selects the BrawlTools bracket that matches the draft rank", () => {
    expect(metaEvidence(10, map, "mythic", stats).winRate).toBeGreaterThan(50);
    expect(metaEvidence(10, map, "legendary", stats).winRate).toBeLessThan(50);
  });

  it("keeps BrawlTools use rate unknown", () => {
    expect(metaEvidence(10, map, "mythic", stats).useRate).toBeNull();
  });

  it("uses matching rank observations and preserves their real sample size", () => {
    const observed: MapMeta[] = [
      ...stats,
      { mapId: 1, rank: "mythic", brawlerId: 10, winRate: 75, useRate: 12, sampleSize: 30, source: "official-collector" },
      { mapId: 1, rank: "legendary", brawlerId: 10, winRate: 20, useRate: 8, sampleSize: 100, source: "official-collector" }
    ];
    const evidence = metaEvidence(10, map, "mythic", observed);
    expect(evidence.level).toBe("exact-map-rank");
    expect(evidence.sampleSize).toBe(30);
    expect(evidence.useRate).toBe(12);
    expect(evidence.winRate).toBeGreaterThan(50);
  });
});
