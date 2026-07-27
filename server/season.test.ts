import { describe, expect, it } from "vitest";
import type { BrawlerCatalogEntry } from "../shared/types.js";
import { activeSeasonNumber, parseSeasonRotations } from "./season.js";

const names = ["Berry", "Tara", "Meg", "Trunk", "Willow", "Kaze"];
const catalog: BrawlerCatalogEntry[] = names.map((name, index) => ({ id: index + 1, name, role: "Test" }));
const html = `
  <script type="application/ld+json">{"datePublished":"2026-06-24T08:00:00Z"}</script>
  <h2>Season 1</h2><p>Free Brawler Rotation:</p><ul><li>Berry</li><li>Tara</li><li>Meg</li></ul>
  <h2>Season 2</h2><p>Free Brawler Rotation:</p><ul><li>Trunk</li><li>Willow</li><li>Kaze</li></ul>`;

describe("official season rotation", () => {
  it("extracts three brawlers for both seasons from release notes", () => {
    expect(parseSeasonRotations(html, catalog).get(1)).toEqual([1, 2, 3]);
    expect(parseSeasonRotations(html, catalog).get(2)).toEqual([4, 5, 6]);
  });

  it("uses the first season near publication and the second later", () => {
    expect(activeSeasonNumber(html, Date.parse("2026-07-17T00:00:00Z"))).toBe(1);
    expect(activeSeasonNumber(html, Date.parse("2026-08-17T00:00:00Z"))).toBe(2);
  });

  it("does not accept incomplete rotations", () => {
    expect(parseSeasonRotations(html, catalog.slice(0, 2)).get(1)).toBeUndefined();
  });
});
