import { describe, expect, it } from "vitest";
import { enrichInventoryFromBrawlTools, normalizeBrawlToolsMaps, normalizeBrawlToolsMeta } from "./brawltools.js";
import { seedBrawlers } from "./seed.js";
import { brawlerImageUrl } from "../shared/types.js";

const maps = [{ id: 15000780, name: "Hard Rock Mine", mapUrl: "https://example.test/map.png", ranked: true, disabled: false, totalMatches: 45_000, popularity: 18, gameMode: { name: "Gem Grab" }, winRateHigh: [{ brawlerId: 16000000, winRate: 58.3 }], winRateLow: [{ brawlerId: 16000001, winRate: 53.2 }] }];

describe("BrawlTools integration", () => {
  it("normalizes active maps and keeps top-ten evidence separate from real samples", () => {
    const normalized = normalizeBrawlToolsMaps(maps);
    expect(normalized[0]).toMatchObject({ id: 15000780, externalId: 15000780, mode: "Gem Grab", ranked: true });
    expect(normalizeBrawlToolsMeta(maps, normalized)[0]).toMatchObject({ brawlerId: 16000000, winRate: 58.3, useRate: null, sampleSize: 0, source: "brawltools-high" });
  });

  it("never turns catalog equipment into owned equipment", () => {
    const source = { ...seedBrawlers[0], owned: { gears: [] } };
    const brawler = enrichInventoryFromBrawlTools([source], [{ id: source.id, name: source.name, className: source.role }])[0];
    expect(brawler.owned).toEqual({ gears: [] });
  });

  it("enriches owned brawlers without claiming unowned equipment", () => {
    const brawler = enrichInventoryFromBrawlTools([seedBrawlers[0]], [{ id: seedBrawlers[0].id, name: "Shelly", className: "Damage Dealer" }])[0];
    expect(brawler.owned.gadget).toEqual(seedBrawlers[0].owned.gadget);
    expect(brawler.role).toBe("Damage Dealer");
    expect(brawler.imageUrl).toBe(brawlerImageUrl(seedBrawlers[0].id));
  });

  it("rejects generic source flags for modes outside the Ranked pool", () => {
    const unsupported = ["Wipeout", "Duels", "Solo Showdown"].map((mode, index) => ({ ...maps[0], id: maps[0].id + index + 1, gameMode: { name: mode } }));
    expect(normalizeBrawlToolsMaps(unsupported).every(map => map.ranked === false)).toBe(true);
  });
});
