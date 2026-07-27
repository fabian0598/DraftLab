import { describe, expect, it } from "vitest";
import { buffyPenalty, buffyRequirement, hasRequiredBuffies, missingBuffies } from "./buffies.js";
import { seedBrawlers } from "./seed.js";

describe("meta Buffies eligibility", () => {
  it("tracks all three available Buffies and applies a graduated penalty", () => {
    const surge = { ...seedBrawlers.find(brawler => brawler.id === 16000038)!, owned: { ...seedBrawlers.find(brawler => brawler.id === 16000038)!.owned, buffies: { gadget: true, starPower: false, hypercharge: true } } };
    expect(hasRequiredBuffies(surge)).toBe(false);
    expect(missingBuffies(surge)).toEqual(["starPower"]);
    expect(buffyPenalty(surge)).toBe(6);
  });

  it("does not assign Buffies to Damian", () => {
    expect(buffyRequirement(16000104)).toBeUndefined();
  });
});
