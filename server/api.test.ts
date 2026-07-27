import { afterAll, describe, expect, it } from "vitest";
import app from "./index.js";
import { seedMaps } from "./seed.js";

afterAll(() => app.close());

describe("local API", () => {
  it("reports healthy local storage", async () => {
    const response = await app.inject({ method: "GET", url: "/api/health" });
    expect(response.statusCode).toBe(200);
    expect(response.json().database).toBe("ready");
  });

  it("returns three map-aware recommendations", async () => {
    const response = await app.inject({
      method: "POST", url: "/api/recommend",
      payload: { kind: "pick", draft: { rank: "mythic", mapId: seedMaps[0].id, side: "A", pickSlot: 1, phase: "pick", bans: [], allyPicks: [], enemyPicks: [], allyPrePicks: [] } }
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.map.id).toBe(seedMaps[0].id);
    expect(body.recommendations).toHaveLength(3);
  });

  it("returns ranked overview analytics", async () => {
    const response = await app.inject({ method: "GET", url: "/api/analytics/overview" });
    expect(response.statusCode).toBe(200);
    expect(response.json().games).toBeGreaterThan(0);
  });

  it("returns locally saved player tags", async () => {
    const response = await app.inject({ method: "GET", url: "/api/profile/saved" });
    expect(response.statusCode).toBe(200);
    expect(Array.isArray(response.json())).toBe(true);
  });

  it("rejects non-loopback hosts and origins", async () => {
    const badHost = await app.inject({ method: "GET", url: "/api/health", headers: { host: "attacker.example" } });
    expect(badHost.statusCode).toBe(421);
    const badOrigin = await app.inject({ method: "GET", url: "/api/health", headers: { host: "localhost:3100", origin: "https://attacker.example" } });
    expect(badOrigin.statusCode).toBe(403);
  });

  it("strictly validates API inputs", async () => {
    const filters = await app.inject({ method: "GET", url: "/api/analytics/overview?days=forever" });
    expect(filters.statusCode).toBe(400);
    const inventory = await app.inject({
      method: "PATCH",
      url: `/api/profile/brawlers/${seedMaps[0].id}`,
      payload: { id: seedMaps[0].id + 1, name: "Injected", power: 11, trophies: 0, prestige: 0, role: "Test", owned: { gears: [] } }
    });
    expect(inventory.statusCode).toBe(400);
  });
});
