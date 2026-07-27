import Fastify from "fastify";
import cors from "@fastify/cors";
import staticPlugin from "@fastify/static";
import path from "node:path";
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { DraftState, InventoryBrawler } from "../shared/types.js";
import { exportBackup, getActiveSnapshot, getMapsWithRankedEvidence as getMaps, getMatches, getMetaStats, getProfile, getSavedPlayers, getTeamProfiles, replaceTeamProfiles, restoreBackup, saveDraft, saveSnapshot, updateBrawler, updateDraftOutcome } from "./db.js";
import { recommend } from "./scoring.js";
import { syncMapCatalog, syncProfile, syncTeamProfiles } from "./sync.js";
import { calibration, filterMatches, groupPerformance, improvements, overview } from "./analytics.js";
import { collectorStatus, rebuildCombinedSnapshot, runOfficialCollector } from "./collector.js";
import { syncBrawlTools } from "./brawltools.js";
import { buffyAvailability } from "./buffies.js";
import { buildMatchupOverview } from "./matchups.js";

try { process.loadEnvFile?.(); } catch { /* .env is optional */ }

const startupSnapshot = getActiveSnapshot();
if (startupSnapshot?.patchVersion !== "evidence-v2" && startupSnapshot?.sources.some((source: string) => /brawltools|official-collector/i.test(source))) rebuildCombinedSnapshot();

const app = Fastify({ bodyLimit: 10 * 1024 * 1024, logger: { level: process.env.NODE_ENV === "test" ? "silent" : "info" } });
await app.register(cors, { origin: ["http://127.0.0.1:5173", "http://localhost:5173"] });
const loopbackHost = /^(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/i;
const loopbackIpv6Host = /^\[::1\](?::\d{1,5})?$/;
app.addHook("onRequest", async (request, reply) => {
  const host = request.headers.host ?? "";
  if (!loopbackHost.test(host) && !loopbackIpv6Host.test(host)) {
    return reply.code(421).send({ error: "DraftLab only accepts requests addressed to localhost." });
  }
  const origin = request.headers.origin;
  if (!origin) return;
  try {
    const url = new URL(origin);
    if (!["localhost", "127.0.0.1", "::1"].includes(url.hostname)) throw new Error("non-loopback origin");
  } catch {
    return reply.code(403).send({ error: "Cross-origin requests must come from localhost." });
  }
});

const rankSchema = z.enum(["bronze", "silver", "gold", "diamond", "mythic", "legendary", "masters", "pro"]);
const positiveId = z.number().int().positive();
const playerTagSchema = z.string().trim().min(3).max(20).regex(/^#?[A-Za-z0-9]+$/);
const equipmentSchema = z.object({ id: positiveId, name: z.string().min(1).max(100) }).strict();
const inventorySchema = z.object({
  id: positiveId,
  name: z.string().min(1).max(100),
  power: z.number().int().min(1).max(11),
  trophies: z.number().int().nonnegative(),
  prestige: z.number().int().nonnegative(),
  imageUrl: z.string().url().max(2_000).optional(),
  role: z.string().max(100),
  temporary: z.boolean().optional(),
  owned: z.object({
    gadget: equipmentSchema.optional(),
    starPower: equipmentSchema.optional(),
    gears: z.array(equipmentSchema).max(10),
    hypercharge: equipmentSchema.optional(),
    buffies: z.object({ gadget: z.boolean(), starPower: z.boolean(), hypercharge: z.boolean() }).strict().optional()
  }).strict()
}).strict();
const draftSchema = z.object({
  rank: rankSchema, mapId: positiveId, side: z.enum(["A", "B"]), pickSlot: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  phase: z.enum(["setup", "ban", "pick", "equipment", "complete"]),
  bans: z.array(positiveId).max(12).default([]),
  allyPicks: z.array(positiveId).max(3).default([]),
  enemyPicks: z.array(positiveId).max(3).default([]),
  allyPrePicks: z.array(positiveId).max(3).default([]),
  allyQueue: z.array(z.string().max(20).regex(/^$|^#?[A-Za-z0-9]+$/)).max(3).default([])
}).strict();

app.get("/api/health", async () => ({
  ok: true, tokenConfigured: Boolean(process.env.SUPERCELL_API_TOKEN), database: "ready",
  snapshot: getActiveSnapshot(), profile: getProfile() ? "ready" : "missing"
}));

app.get("/api/profile", async () => getProfile());
app.get("/api/profile/saved", async () => getSavedPlayers());
app.get("/api/team", async () => getTeamProfiles());
app.get("/api/buffies/requirements", async () => buffyAvailability);
app.post("/api/profile/sync", async (request, reply) => {
  const parsed = z.object({ playerTag: playerTagSchema }).strict().safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: "Enter a valid player tag." });
  try { return await syncProfile(parsed.data.playerTag); }
  catch (error) { return reply.code(502).send({ error: error instanceof Error ? error.message : "Profile sync failed" }); }
});
app.post("/api/team/sync", async (request, reply) => {
  const parsed = z.object({ playerTags: z.array(playerTagSchema).min(1).max(2) }).strict().safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: "Enter one or two valid teammate tags." });
  try { return { profiles: await syncTeamProfiles(parsed.data.playerTags) }; }
  catch (error) { return reply.code(502).send({ error: error instanceof Error ? error.message : "Teammate sync failed" }); }
});
app.post("/api/team/reset", async () => {
  replaceTeamProfiles([]);
  return { ok: true, profiles: [] };
});

app.patch("/api/profile/brawlers/:id", async (request, reply) => {
  const params = z.object({ id: z.coerce.number().int().positive() }).strict().safeParse(request.params);
  const parsed = inventorySchema.safeParse(request.body);
  if (!params.success || !parsed.success || params.data.id !== parsed.data.id) return reply.code(400).send({ error: "Invalid brawler inventory." });
  updateBrawler(parsed.data as InventoryBrawler); return { ok: true };
});

app.get("/api/maps", async () => getMaps());
app.get("/api/meta/status", async () => ({ snapshot: getActiveSnapshot(), mapCount: getMaps().length, statRows: getMetaStats().length, collector: collectorStatus() }));
app.post("/api/meta/sync", async (_request, reply) => {
  try {
    const maps = await syncMapCatalog();
    const previous = getActiveSnapshot();
    const stats = getMetaStats();
    const id = `sync-${Date.now()}`;
    saveSnapshot(id, "catalog-sync", ["BrawlAPI map catalog", ...(previous?.sources ?? ["Bundled baseline"])], stats);
    return { ok: true, maps: maps.length, snapshot: getActiveSnapshot() };
  } catch (error) {
    return reply.code(502).send({ error: error instanceof Error ? error.message : "Meta sync failed", retainedSnapshot: getActiveSnapshot() });
  }
});

app.post("/api/meta/import", async (request, reply) => {
  const parsed = z.object({ csv: z.string().min(10).max(8 * 1024 * 1024), source: z.string().min(1).max(200).default("Manual CSV export") }).strict().safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: "A CSV export is required." });
  try {
    const rows = parseCsv(parsed.data.csv);
    const maps = getMaps(); const profile = getProfile();
    if (!profile) throw new Error("Sync a profile before importing meta data.");
    const mapByName = new Map(maps.map(m => [m.name.toLowerCase(), m]));
    const brawlerByName = new Map(profile.brawlers.map(b => [b.name.toLowerCase(), b]));
    const number = (row: Record<string,string>, names: string[]) => {
      const key = Object.keys(row).find(k => names.includes(k.toLowerCase().replaceAll(" ", "")));
      return key ? Number(String(row[key]).replace("%", "").replace(",", ".")) : NaN;
    };
    const textValue = (row: Record<string,string>, names: string[]) => {
      const key = Object.keys(row).find(k => names.includes(k.toLowerCase().replaceAll(" ", "")));
      return key ? row[key] : "";
    };
    const stats = rows.flatMap(row => {
      const map = mapByName.get(textValue(row, ["map", "mapname"]).toLowerCase());
      const brawler = brawlerByName.get(textValue(row, ["brawler", "brawlername", "name"]).toLowerCase());
      const winRate = number(row, ["winrate", "adjustedwinrate", "winrateadj"]);
      if (!map || !brawler || !Number.isFinite(winRate)) return [];
      const useRate = number(row, ["userate", "pickrate"]);
      return [{ mapId: map.id, mapName: map.name, mode: map.mode, archetype: map.archetype, brawlerId: brawler.id, winRate, useRate: Number.isFinite(useRate) ? useRate : null, sampleSize: number(row, ["samplesize", "battles", "games", "picks"]) || 1 }];
    });
    if (!stats.length) throw new Error("No rows matched known map and brawler names. Expected columns like Map, Brawler, Win Rate, Use Rate, and Battles.");
    saveSnapshot(`csv-${Date.now()}`, "manual-csv", [parsed.data.source], stats);
    return { ok: true, imported: stats.length, snapshot: getActiveSnapshot() };
  } catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "CSV import failed" }); }
});

app.post("/api/meta/brawltools/sync", async (_request, reply) => {
  try { return { ok: true, ...(await syncBrawlTools()), status: collectorStatus(), snapshot: getActiveSnapshot() }; }
  catch (error) { return reply.code(502).send({ error: error instanceof Error ? error.message : "BrawlTools sync failed", retainedSnapshot: getActiveSnapshot() }); }
});

app.post("/api/collector/run", async (request, reply) => {
  const parsed = z.object({ limit: z.number().int().min(1).max(100).default(20) }).strict().safeParse(request.body ?? {});
  if (!parsed.success) return reply.code(400).send({ error: "Collector limit must be between 1 and 100." });
  try { return { ok: true, ...(await runOfficialCollector(parsed.data.limit)), status: collectorStatus(), snapshot: getActiveSnapshot() }; }
  catch (error) { return reply.code(502).send({ error: error instanceof Error ? error.message : "Collector run failed" }); }
});

app.get("/api/collector/status", async () => collectorStatus());

app.post("/api/recommend", async (request, reply) => {
  const parsed = z.object({ draft: draftSchema, kind: z.enum(["pick", "ban"]).default("pick"), playerTag: playerTagSchema.optional() }).strict().safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: "Invalid draft state", details: parsed.error.issues });
  const profile = getProfile(); const teammates = getTeamProfiles();
  const activeProfile = parsed.data.playerTag ? teammates.find(member => member.tag === parsed.data.playerTag) ?? (profile?.tag === parsed.data.playerTag ? profile : undefined) : profile;
  if (!activeProfile) return reply.code(409).send({ error: "Sync the selected player profile first." });
  const assignedSlot = parsed.data.playerTag ? parsed.data.draft.allyQueue.indexOf(parsed.data.playerTag) + 1 : 0;
  const draft = assignedSlot ? { ...parsed.data.draft, pickSlot: assignedSlot as 1 | 2 | 3 } : parsed.data.draft;
  return recommend(draft as DraftState, activeProfile, getMaps(), getMetaStats(), getMatches(), parsed.data.kind, [activeProfile, ...teammates, ...(profile ? [profile] : [])].flatMap(member => member.brawlers));
});

app.post("/api/matchups/overview", async (request, reply) => {
  const parsed = z.object({ draft: draftSchema }).strict().safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: "Invalid draft state" });
  if (parsed.data.draft.allyPicks.length !== 3 || parsed.data.draft.enemyPicks.length !== 3) {
    return reply.code(409).send({ error: "Complete all six draft slots first." });
  }
  const map = getMaps().find(candidate => candidate.id === parsed.data.draft.mapId);
  if (!map) return reply.code(404).send({ error: "Map not found." });
  const catalog = new Map(
    [getProfile(), ...getTeamProfiles()].filter(Boolean).flatMap(member => member!.brawlers).map(brawler => [brawler.id, brawler])
  );
  const allies = parsed.data.draft.allyPicks.map(id => catalog.get(id));
  const enemies = parsed.data.draft.enemyPicks.map(id => catalog.get(id));
  if (allies.some(brawler => !brawler) || enemies.some(brawler => !brawler)) {
    return reply.code(409).send({ error: "One or more selected brawlers are missing from the local catalog." });
  }
  return buildMatchupOverview(allies as InventoryBrawler[], enemies as InventoryBrawler[], map, getMetaStats(), parsed.data.draft.rank);
});

app.post("/api/drafts", async (request, reply) => {
  const parsed = draftSchema.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ error: "Invalid draft state" });
  const id = randomUUID(); saveDraft(id, parsed.data); return reply.code(201).send({ id });
});
app.patch("/api/drafts/:id/outcome", async (request, reply) => {
  const params = z.object({ id: z.string().uuid() }).strict().safeParse(request.params);
  const outcome = z.object({
    result: z.enum(["victory", "defeat", "draw"]),
    recommendationFollowed: z.boolean().optional(),
    notes: z.string().max(2_000).optional()
  }).strict().safeParse(request.body);
  if (!params.success || !outcome.success) return reply.code(400).send({ error: "Invalid draft outcome." });
  updateDraftOutcome(params.data.id, outcome.data); return { ok: true };
});

const filterSchema = z.object({
  days: z.coerce.number().int().min(1).max(3_650).optional(),
  rank: rankSchema.optional(),
  mode: z.string().min(1).max(100).optional(),
  mapId: z.coerce.number().int().positive().optional(),
  brawlerId: z.coerce.number().int().positive().optional(),
  pickSlot: z.coerce.number().int().min(1).max(3).optional()
}).strict();
const filtered = (query: unknown) => {
  const parsed = filterSchema.safeParse(query);
  return parsed.success ? filterMatches(getMatches(), parsed.data) : null;
};
app.get("/api/analytics/overview", async (request, reply) => {
  const rows = filtered(request.query);
  return rows ? overview(rows) : reply.code(400).send({ error: "Invalid analytics filters." });
});
app.get("/api/analytics/maps", async (request, reply) => {
  const rows = filtered(request.query);
  return rows ? groupPerformance(rows, "map") : reply.code(400).send({ error: "Invalid analytics filters." });
});
app.get("/api/analytics/brawlers", async (request, reply) => {
  const rows = filtered(request.query);
  return rows ? groupPerformance(rows, "brawler") : reply.code(400).send({ error: "Invalid analytics filters." });
});
app.get("/api/analytics/improvements", async (request, reply) => {
  const rows = filtered(request.query);
  return rows ? improvements(rows) : reply.code(400).send({ error: "Invalid analytics filters." });
});
app.get("/api/analytics/calibration", async (request, reply) => {
  const rows = filtered(request.query);
  return rows ? calibration(rows) : reply.code(400).send({ error: "Invalid analytics filters." });
});
app.get("/api/analytics/export", async (_request, reply) => {
  const rows = getMatches();
  const columns = ["playedAt", "mapName", "mode", "rank", "brawlerName", "result", "duration", "pickSlot", "recommendationFollowed", "predictedConfidence", "notes"] as const;
  const quote = (value: unknown) => `"${String(value ?? "").replaceAll('"', '""')}"`;
  const csv = [columns.join(","), ...rows.map(row => columns.map(column => quote(row[column])).join(","))].join("\n");
  return reply.header("Content-Type", "text/csv").header("Content-Disposition", "attachment; filename=ranked-history.csv").send(csv);
});

app.get("/api/backup", async (_request, reply) => reply.header("Content-Disposition", "attachment; filename=draftlab-backup.json").send(exportBackup()));
app.post("/api/backup/restore", async (request, reply) => {
  try { restoreBackup(request.body); return { ok: true }; }
  catch (error) { return reply.code(400).send({ error: error instanceof Error ? error.message : "Restore failed" }); }
});

function parseCsv(input: string): Record<string, string>[] {
  const lines: string[][] = []; let row: string[] = []; let cell = ""; let quoted = false;
  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (char === '"' && quoted && input[i + 1] === '"') { cell += '"'; i++; }
    else if (char === '"') quoted = !quoted;
    else if (char === "," && !quoted) { row.push(cell.trim()); cell = ""; }
    else if ((char === "\n" || char === "\r") && !quoted) { if (char === "\r" && input[i + 1] === "\n") i++; row.push(cell.trim()); if (row.some(Boolean)) lines.push(row); row = []; cell = ""; }
    else cell += char;
  }
  row.push(cell.trim()); if (row.some(Boolean)) lines.push(row);
  const headers = lines.shift() ?? [];
  return lines.map(values => Object.fromEntries(headers.map((header, index) => [header, values[index] ?? ""])));
}

if (process.env.NODE_ENV === "production") {
  const root = path.resolve(process.cwd(), "dist/web");
  if (fs.existsSync(root)) {
    await app.register(staticPlugin, { root });
    app.setNotFoundHandler((request, reply) => request.url.startsWith("/api/") ? reply.code(404).send({ error: "Not found" }) : reply.sendFile("index.html"));
  }
}

const port = Number(process.env.PORT ?? 3100);
if (process.env.NODE_ENV !== "test") {
  await app.listen({ host: "127.0.0.1", port });
  if (process.env.SUPERCELL_API_TOKEN && process.env.COLLECTOR_ENABLED !== "false") {
    const interval = setInterval(() => runOfficialCollector().catch(error => app.log.warn({ error }, "Official collector cycle failed")), Number(process.env.COLLECTOR_INTERVAL_MINUTES ?? 20) * 60_000);
    interval.unref();
    setTimeout(() => runOfficialCollector().catch(error => app.log.warn({ error }, "Initial official collector cycle failed")), 2_000).unref();
  }
}

export default app;
