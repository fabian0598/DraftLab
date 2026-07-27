import { describe, expect, it, vi } from "vitest";
import { analyzePostGame, fetchLatestMapBattle, findLatestMapBattle } from "./postgame.js";
import { seedBrawlers, seedMaps, seedStats } from "./seed.js";

const tags = ["#ME", "#A2", "#A3", "#E1", "#E2", "#E3"];
const logItem = (battleTime: string, mapName = seedMaps[0].name, mapId = seedMaps[0].id) => ({
  battleTime, event: { id: mapId, map: mapName, mode: "gemGrab" },
  battle: {
    type: "soloRanked", result: "victory", duration: 90,
    teams: [seedBrawlers.slice(0, 3), seedBrawlers.slice(3, 6)].map((team, teamIndex) => team.map((brawler, index) => ({
      tag: tags[teamIndex * 3 + index], name: `Player ${teamIndex * 3 + index + 1}`, brawler: { id: brawler.id, name: brawler.name.toUpperCase(), power: 11 }
    })))
  }
});

describe("post-game battle lookup", () => {
  it("returns the newest Ranked game on the entered map", () => {
    const latest = logItem("20260717T150000.000Z");
    const found = findLatestMapBattle([
      logItem("20260717T140000.000Z"), logItem("20260717T160000.000Z", "Double Swoosh", seedMaps[1].id), latest
    ], seedMaps[0], "#ME", "supercell");
    expect(found).toMatchObject({ source: "supercell", battleTime: "2026-07-17T15:00:00.000Z", mapName: seedMaps[0].name, result: "victory", ownTeam: 0 });
  });

  it("falls back to BrawlTools when the official battle log fails", async () => {
    const request = vi.fn(async (url: string | URL | Request) => String(url).includes("api.brawlstars.com")
      ? new Response("unavailable", { status: 503 })
      : Response.json({ data: { items: [logItem("20260717T150000.000Z")] } })) as typeof fetch;
    const lookup = await fetchLatestMapBattle("#ME", seedMaps[0], { supercellToken: "test-token" }, request);
    expect(lookup.battle).toMatchObject({ source: "brawltools", mapName: seedMaps[0].name });
    expect(lookup.checked).toEqual(["supercell", "brawltools"]);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("builds the composition review from the returned teams", () => {
    const battle = findLatestMapBattle([logItem("20260717T150000.000Z")], seedMaps[0], "#ME", "supercell")!;
    const review = analyzePostGame(battle, seedMaps[0], seedBrawlers, seedStats, "mythic");
    expect(review.allies.map(brawler => brawler.id)).toEqual(seedBrawlers.slice(0, 3).map(brawler => brawler.id));
    expect(review.overview.cells).toHaveLength(9);
    expect(review.winRates.allies).toHaveLength(3);
    expect(review.winRates.enemies).toHaveLength(3);
    expect(review.winRates.allies.every(Number.isFinite)).toBe(true);
    expect(review.summary).toMatch(/result|win/i);
    expect(review.takeaway).toBeTruthy();
  });
});
