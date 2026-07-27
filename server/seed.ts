import type { GameMap, InventoryBrawler, MapMeta, RankedMatch } from "../shared/types.js";
import { brawlerImageUrl } from "../shared/types.js";

const gear = (id: number, name: string) => ({ id, name });

export const seedBrawlers: InventoryBrawler[] = [
  [16000000, "Shelly", "Damage Dealer"], [16000001, "Colt", "Damage Dealer"],
  [16000002, "Bull", "Tank"], [16000003, "Brock", "Marksman"],
  [16000004, "Rico", "Damage Dealer"], [16000005, "Spike", "Damage Dealer"],
  [16000006, "Barley", "Artillery"], [16000007, "Jessie", "Controller"],
  [16000008, "Nita", "Damage Dealer"], [16000009, "Dynamike", "Artillery"],
  [16000010, "El Primo", "Tank"], [16000011, "Mortis", "Assassin"],
  [16000012, "Crow", "Assassin"], [16000013, "Poco", "Support"],
  [16000014, "Bo", "Controller"], [16000015, "Piper", "Marksman"],
  [16000016, "Pam", "Support"], [16000017, "Tara", "Damage Dealer"],
  [16000018, "Darryl", "Tank"], [16000019, "Penny", "Controller"],
  [16000020, "Frank", "Tank"], [16000021, "Gene", "Support"],
  [16000022, "Tick", "Artillery"], [16000023, "Leon", "Assassin"],
  [16000024, "Rosa", "Tank"], [16000025, "Carl", "Damage Dealer"],
  [16000026, "Bibi", "Tank"], [16000027, "Bea", "Marksman"],
  [16000028, "Max", "Support"], [16000029, "Mr. P", "Controller"],
  [16000030, "Sprout", "Artillery"], [16000031, "Byron", "Support"],
  [16000032, "Squeak", "Controller"], [16000033, "Belle", "Marksman"],
  [16000034, "Surge", "Damage Dealer"], [16000035, "Colette", "Damage Dealer"],
  [16000036, "Lou", "Controller"], [16000037, "Ruffs", "Support"],
  [16000038, "Buzz", "Assassin"], [16000039, "Griff", "Damage Dealer"],
  [16000040, "Grom", "Artillery"], [16000041, "Mandy", "Marksman"],
  [16000042, "Gale", "Controller"], [16000043, "Meg", "Tank"],
  [16000044, "8-Bit", "Damage Dealer"], [16000045, "Edgar", "Assassin"],
  [16000046, "Nani", "Marksman"], [16000047, "Amber", "Controller"]
].map(([id, name, role], index) => ({
  id: id as number,
  name: name as string,
  role: role as string,
  power: index % 7 === 0 ? 10 : 11,
  trophies: 450 + ((index * 47) % 600),
  prestige: index % 5,
  imageUrl: brawlerImageUrl(id as number),
  owned: {
    gadget: gear(23000000 + index * 10, index % 2 ? "Tactical Gadget" : "Utility Gadget"),
    starPower: gear(23000001 + index * 10, index % 2 ? "Pressure Play" : "Field Control"),
    gears: [gear(62000000, "Damage"), gear(62000001, index % 3 ? "Shield" : "Vision")],
    hypercharge: index % 3 === 0 ? gear(23000002 + index * 10, "Hypercharge") : undefined,
    buffies: { gadget: index % 4 === 0, starPower: index % 5 === 0, hypercharge: index % 6 === 0 }
  }
}));

const baseMaps: GameMap[] = [
  { id: 15000001, name: "Hard Rock Mine", mode: "Gem Grab", archetype: "laned", ranked: true },
  { id: 15000002, name: "Double Swoosh", mode: "Gem Grab", archetype: "bushy", ranked: true },
  { id: 15000003, name: "Last Stop", mode: "Gem Grab", archetype: "mixed", ranked: true },
  { id: 15000004, name: "Shooting Star", mode: "Bounty", archetype: "open", ranked: true },
  { id: 15000005, name: "Canal Grande", mode: "Bounty", archetype: "walled", ranked: true },
  { id: 15000006, name: "Belle's Rock", mode: "Knockout", archetype: "thrower", ranked: true },
  { id: 15000007, name: "Out in the Open", mode: "Knockout", archetype: "open", ranked: true },
  { id: 15000008, name: "Center Stage", mode: "Brawl Ball", archetype: "close", ranked: true },
  { id: 15000009, name: "Pinball Dreams", mode: "Brawl Ball", archetype: "walled", ranked: true },
  { id: 15000010, name: "Safe Zone", mode: "Heist", archetype: "laned", ranked: true },
  { id: 15000011, name: "Kaboom Canyon", mode: "Heist", archetype: "open", ranked: true },
  { id: 15000012, name: "Ring of Fire", mode: "Hot Zone", archetype: "open", ranked: true },
  { id: 15000013, name: "Parallel Plays", mode: "Hot Zone", archetype: "laned", ranked: true }
];

export const seedMaps: GameMap[] = baseMaps;

const roleMapBoost: Record<string, Record<string, number>> = {
  open: { Marksman: 10, Artillery: 3, Tank: -8, Assassin: -2 },
  bushy: { Tank: 8, Assassin: 7, Marksman: -6, Controller: 3 },
  walled: { Artillery: 9, Assassin: 4, Marksman: -4, Tank: 3 },
  laned: { Controller: 7, Damage: 5, Support: 4 },
  thrower: { Artillery: 11, Assassin: 5, Tank: -3 },
  close: { Tank: 10, Assassin: 6, Marksman: -9 },
  mixed: { Controller: 5, Support: 4, Damage: 4 }
};

export const seedStats: MapMeta[] = seedMaps.flatMap((map, mapIndex) => seedBrawlers.map((b, i) => {
  const boosts = roleMapBoost[map.archetype] ?? {};
  const roleBoost = Object.entries(boosts).find(([key]) => b.role.includes(key))?.[1] ?? 0;
  const modeBoost = map.mode === "Heist" && ["Colt", "Colette", "8-Bit", "Jessie", "Nita"].includes(b.name) ? 8 : 0;
  const raw = 48 + roleBoost + modeBoost + (((i * 13 + mapIndex * 7) % 11) - 5);
  return { mapId: map.id, mapName: map.name, mode: map.mode, archetype: map.archetype, brawlerId: b.id, winRate: Math.max(31, Math.min(72, raw)), useRate: 1 + ((i * 7 + mapIndex) % 15), sampleSize: 80 + ((i * 97 + mapIndex * 211) % 2200) };
}));

export const seedMatches: RankedMatch[] = Array.from({ length: 34 }, (_, i) => {
  const map = seedMaps[i % seedMaps.length];
  const brawler = seedBrawlers[(i * 5) % 24];
  const win = ![1, 4, 8].includes(i % 10);
  return {
    id: `demo-${i}`,
    playedAt: new Date(Date.now() - i * 7.2e7).toISOString(),
    mapId: map.id,
    mapName: map.name,
    mode: map.mode,
    rank: i < 12 ? "legendary" : "mythic",
    brawlerId: brawler.id,
    brawlerName: brawler.name,
    result: win ? "victory" : "defeat",
    duration: 75 + (i * 17) % 90,
    starPlayer: win && i % 3 === 0,
    pickSlot: (i % 3) + 1,
    recommendationFollowed: i % 4 !== 0,
    predictedConfidence: 52 + (i * 7) % 35
  };
});
