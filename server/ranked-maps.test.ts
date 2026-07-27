import { describe, expect, it } from "vitest";
import type { GameMap } from "../shared/types.js";
import { applyRecentRankedMapEvidence } from "./ranked-maps.js";

const now = Date.parse("2026-07-17T12:00:00Z");
const map = (id: number, name: string, mode = "Heist", ranked = false): GameMap => ({ id, name, mode, ranked, archetype: "mixed" });

describe("effective Ranked map pool", () => {
  it("activates a recently observed Ranked map without preserving an expired override", () => {
    const maps = [map(15000886, "Safe(r) Zone"), map(2, "Old Map"), map(3, "Event Map", "Wipeout"), map(4, "Catalog Map", "Heist", true)];
    const evidence = [
      { mapId: 15000886, battleTime: new Date(now - 60_000).toISOString() },
      { mapId: 2, battleTime: new Date(now - 8 * 864e5).toISOString() },
      { mapId: 3, battleTime: new Date(now - 60_000).toISOString() }
    ];
    const result = applyRecentRankedMapEvidence(maps, evidence, now);
    expect(result.map(item => [item.name, item.ranked])).toEqual([
      ["Safe(r) Zone", true], ["Old Map", false], ["Event Map", false], ["Catalog Map", true]
    ]);
  });
});
