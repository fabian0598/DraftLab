import { describe, expect, it } from "vitest";
import { filterMatches, improvements, overview } from "./analytics.js";
import { seedMatches } from "./seed.js";

describe("ranked analytics", () => {
  it("calculates overview and confidence bounds", () => {
    const result = overview(seedMatches);
    expect(result.games).toBe(seedMatches.length);
    expect(result.confidenceLow).toBeLessThan(result.winRate);
    expect(result.confidenceHigh).toBeGreaterThan(result.winRate);
  });

  it("filters by date and mode", () => {
    const mode = seedMatches[0].mode;
    const rows = filterMatches(seedMatches, { days: 7, mode });
    expect(rows.every(row => row.mode === mode)).toBe(true);
    expect(rows.length).toBeGreaterThan(0);
  });

  it("does not label fewer than five games as a confirmed weakness", () => {
    const result = improvements(seedMatches.slice(0, 4));
    expect(result.every(item => item.type === "insufficient-evidence")).toBe(true);
  });
});
