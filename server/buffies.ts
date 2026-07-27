import type { InventoryBrawler } from "../shared/types.js";

export type BuffyKind = "gadget" | "starPower" | "hypercharge";
export type BuffyAvailability = { brawlerId: number; kinds: BuffyKind[]; reason: string };

// Buffies roster verified against Supercell's June 2026 release notes. Each
// eligible Brawler has the same three gameplay Buffies; Bling Buffies are cosmetic.
export const buffyAvailability: BuffyAvailability[] = [
  16000000, 16000001, 16000005, 16000011, 16000020, 16000030,
  16000002, 16000012, 16000026, 16000008, 16000014, 16000023,
  16000039, 16000043, 16000050,
  16000004, 16000003, 16000027, 16000052, 16000032, 16000038
].map(brawlerId => ({ brawlerId, kinds: ["gadget", "starPower", "hypercharge"] as BuffyKind[], reason: "Three gameplay Buffies are available" }));

export const BUFFY_MISSING_SCORE_PENALTY = 6;

export function buffyRequirement(brawlerId: number) {
  return buffyAvailability.find(requirement => requirement.brawlerId === brawlerId);
}

export function hasRequiredBuffies(brawler: InventoryBrawler, requirement = buffyRequirement(brawler.id)) {
  if (!requirement) return true;
  const owned = brawler.owned.buffies;
  return requirement.kinds.every(kind => Boolean(owned?.[kind]));
}

export function missingBuffies(brawler: InventoryBrawler, requirement = buffyRequirement(brawler.id)) {
  if (!requirement) return [];
  const owned = brawler.owned.buffies;
  return requirement.kinds.filter(kind => !owned?.[kind]);
}

export function buffyPenalty(brawler: InventoryBrawler) {
  return missingBuffies(brawler).length * BUFFY_MISSING_SCORE_PENALTY;
}
