import { describe, expect, it } from "vitest";
import { displayName, highestRankTier, isRankedBattleType, isRankedMode, rankFormat, rankTierFromName, requiredPower } from "../shared/types.js";

describe("official Ranked tier normalization", () => {
  it("maps current API division names to the draft tier", () => {
    expect(rankTierFromName("MYTHIC III")).toBe("mythic");
    expect(rankTierFromName("LEGENDARY I")).toBe("legendary");
    expect(rankTierFromName("MASTERS")).toBe("masters");
  });

  it("does not guess when the official field is absent", () => {
    expect(rankTierFromName(undefined)).toBeUndefined();
    expect(rankTierFromName("Unknown League")).toBeUndefined();
  });
});

describe("Ranked mode allowlist", () => {
  it("keeps competitive modes and excludes event modes", () => {
    expect(["Gem Grab", "Brawl Ball", "Bounty", "Heist", "Hot Zone", "Knockout"].every(isRankedMode)).toBe(true);
    expect(["Wipeout", "Duels", "Showdown", "Basket Brawl"].some(isRankedMode)).toBe(false);
  });

  it("accepts only explicit Ranked battle types", () => {
    expect(["ranked", "soloRanked", "teamRanked", "powerMatch"].every(isRankedBattleType)).toBe(true);
    expect(["friendly", "challenge", "notRanked"].some(isRankedBattleType)).toBe(false);
  });
});

describe("terminal Ranked rules", () => {
  it("normalizes API brawler names consistently", () => {
    expect(["SHELLY", "Shelly", "shelly"].map(displayName)).toEqual(["Shelly", "Shelly", "Shelly"]);
    expect(displayName("LARRY & LAWRIE")).toBe("Larry & Lawrie");
    expect(displayName("8-BIT")).toBe("8-Bit");
    expect(displayName("MR. P")).toBe("Mr. P");
  });

  it("uses the highest teammate rank for format and power rules", () => {
    expect(highestRankTier(["silver", "gold"])).toBe("gold");
    expect(highestRankTier(["gold", "mythic", "diamond"])).toBe("mythic");
    expect(rankFormat("gold")).toBe("all-pick");
    expect(rankFormat("diamond")).toBe("ban-all-pick");
    expect(rankFormat("mythic")).toBe("ban-turn-pick");
    expect(requiredPower("gold")).toBe(9);
    expect(requiredPower("mythic")).toBe(11);
  });
});
