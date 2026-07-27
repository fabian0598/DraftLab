import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import type { BrawlerCatalogEntry, GameMap, InventoryBrawler, MapMeta, PlayerProfile, RankedMatch, SavedPlayer } from "../shared/types.js";
import { brawlerImageUrl, displayName, safeText } from "../shared/types.js";
import { applyRecentRankedMapEvidence, type RankedMapEvidence } from "./ranked-maps.js";
import { seedBrawlers, seedMaps, seedMatches, seedStats } from "./seed.js";

const dataDir = path.resolve(process.env.DRAFTLAB_DATA_DIR ?? path.join(process.cwd(), "data"));
fs.mkdirSync(dataDir, { recursive: true });

const db = new Database(path.join(dataDir, "draftlab.sqlite"));
db.pragma("journal_mode = WAL");
db.exec(`
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS profile (tag TEXT PRIMARY KEY, name TEXT NOT NULL, trophies INTEGER NOT NULL, synced_at TEXT NOT NULL, source TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS inventory (brawler_id INTEGER PRIMARY KEY, json TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS brawler_catalog (brawler_id INTEGER PRIMARY KEY, json TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS maps (id INTEGER PRIMARY KEY, json TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS meta_snapshots (id TEXT PRIMARY KEY, generated_at TEXT NOT NULL, patch_version TEXT NOT NULL, sources TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS meta_stats (snapshot_id TEXT NOT NULL, map_id INTEGER, brawler_id INTEGER NOT NULL, json TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS idx_meta_lookup ON meta_stats(snapshot_id, map_id, brawler_id);
  CREATE TABLE IF NOT EXISTS matches (id TEXT PRIMARY KEY, played_at TEXT NOT NULL, map_id INTEGER, brawler_id INTEGER, result TEXT NOT NULL, json TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS drafts (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, outcome TEXT, json TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS collector_players (tag TEXT PRIMARY KEY, priority INTEGER NOT NULL DEFAULT 0, last_polled TEXT, next_poll TEXT);
  CREATE TABLE IF NOT EXISTS observed_battles (id TEXT PRIMARY KEY, battle_time TEXT NOT NULL, map_id INTEGER, map_name TEXT NOT NULL, mode TEXT NOT NULL, json TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS idx_observed_map ON observed_battles(map_id, battle_time);
  CREATE TABLE IF NOT EXISTS external_meta (provider TEXT NOT NULL, map_id INTEGER NOT NULL, brawler_id INTEGER NOT NULL, rank TEXT NOT NULL DEFAULT '', json TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY(provider, map_id, brawler_id, rank));
  CREATE TABLE IF NOT EXISTS saved_players (tag TEXT PRIMARY KEY, name TEXT NOT NULL, last_used TEXT NOT NULL);
`);

for (const migration of [
  "ALTER TABLE profile ADD COLUMN current_rank TEXT",
  "ALTER TABLE profile ADD COLUMN ranked_rank_name TEXT",
  "ALTER TABLE profile ADD COLUMN ranked_elo INTEGER"
]) {
  try { db.exec(migration); } catch (error) { if (!String(error).includes("duplicate column name")) throw error; }
}

const rowCount = (table: string) => (db.prepare(`SELECT COUNT(*) count FROM ${table}`).get() as { count: number }).count;
const sanitizeEquipment = (item: any) => item && typeof item === "object" ? { ...item, name: displayName(item.name) } : undefined;
const sanitizeBrawler = (brawler: InventoryBrawler): InventoryBrawler => ({
  ...brawler,
  name: displayName(brawler.name),
  role: displayName(brawler.role),
  imageUrl: brawlerImageUrl(brawler.id),
  owned: {
    ...brawler.owned,
    gadget: sanitizeEquipment(brawler.owned?.gadget),
    starPower: sanitizeEquipment(brawler.owned?.starPower),
    gears: Array.isArray(brawler.owned?.gears) ? brawler.owned.gears.map(sanitizeEquipment).filter(Boolean) : [],
    hypercharge: sanitizeEquipment(brawler.owned?.hypercharge)
  }
});

if (rowCount("maps") === 0) {
  const insert = db.prepare("INSERT INTO maps(id, json) VALUES (?, ?)");
  const tx = db.transaction(() => seedMaps.forEach(map => insert.run(map.id, JSON.stringify(map))));
  tx();
}

if (rowCount("inventory") === 0) {
  const insert = db.prepare("INSERT INTO inventory(brawler_id, json) VALUES (?, ?)");
  const tx = db.transaction(() => seedBrawlers.forEach(b => insert.run(b.id, JSON.stringify(b))));
  tx();
  db.prepare("INSERT OR IGNORE INTO profile(tag, name, trophies, synced_at, source) VALUES (?, ?, ?, ?, ?)")
    .run("#DEMO", "Local Player", 42000, new Date().toISOString(), "demo");
}

if (rowCount("brawler_catalog") === 0) {
  const insert = db.prepare("INSERT INTO brawler_catalog(brawler_id, json) VALUES (?, ?)");
  const rows = db.prepare("SELECT json FROM inventory").all() as Array<{ json: string }>;
  const tx = db.transaction(() => rows.forEach(row => {
    const brawler = JSON.parse(row.json) as InventoryBrawler;
    insert.run(brawler.id, JSON.stringify({ id: brawler.id, name: brawler.name, role: brawler.role, imageUrl: brawler.imageUrl }));
  }));
  tx();
}

if (rowCount("meta_snapshots") === 0) {
  const id = "bundled-demo-v1";
  db.prepare("INSERT INTO meta_snapshots(id, generated_at, patch_version, sources, active) VALUES (?, ?, ?, ?, 1)")
    .run(id, new Date().toISOString(), "bundled-baseline", JSON.stringify(["Bundled archetype model"]));
  const insert = db.prepare("INSERT INTO meta_stats(snapshot_id, map_id, brawler_id, json) VALUES (?, ?, ?, ?)");
  const tx = db.transaction(() => seedStats.forEach(s => insert.run(id, s.mapId ?? null, s.brawlerId, JSON.stringify(s))));
  tx();
}

if (rowCount("matches") === 0) {
  const insert = db.prepare("INSERT INTO matches(id, played_at, map_id, brawler_id, result, json) VALUES (?, ?, ?, ?, ?, ?)");
  const tx = db.transaction(() => seedMatches.forEach(m => insert.run(m.id, m.playedAt, m.mapId, m.brawlerId, m.result, JSON.stringify(m))));
  tx();
}

db.prepare("INSERT OR IGNORE INTO saved_players(tag, name, last_used) SELECT tag, name, synced_at FROM profile WHERE tag <> '#DEMO'").run();
const savedTeamRow = db.prepare("SELECT value FROM settings WHERE key='team_profiles'").get() as { value: string } | undefined;
if (savedTeamRow) {
  try {
    const insertSaved = db.prepare("INSERT OR IGNORE INTO saved_players(tag, name, last_used) VALUES (?, ?, ?)");
    const savedTeam = JSON.parse(savedTeamRow.value) as PlayerProfile[];
    const migrateTeam = db.transaction(() => savedTeam.forEach(player => insertSaved.run(player.tag, player.name, player.syncedAt ?? new Date().toISOString())));
    migrateTeam();
  } catch { /* Ignore malformed legacy teammate settings. */ }
}

export function getProfile(): PlayerProfile | null {
  const profile = db.prepare("SELECT * FROM profile ORDER BY synced_at DESC LIMIT 1").get() as any;
  if (!profile) return null;
  const brawlers = db.prepare("SELECT json FROM inventory ORDER BY brawler_id").all().map((row: any) => sanitizeBrawler(JSON.parse(row.json)));
  return { tag: safeText(profile.tag), name: displayName(profile.name), trophies: profile.trophies, currentRank: profile.current_rank ?? undefined, rankedRankName: safeText(profile.ranked_rank_name) || undefined, rankedElo: profile.ranked_elo ?? undefined, syncedAt: profile.synced_at, source: profile.source, brawlers };
}

export function replaceProfile(profile: PlayerProfile) {
  const tx = db.transaction(() => {
    db.prepare("DELETE FROM profile").run();
    db.prepare("DELETE FROM inventory").run();
    db.prepare("INSERT INTO profile(tag, name, trophies, synced_at, source, current_rank, ranked_rank_name, ranked_elo) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(profile.tag, profile.name, profile.trophies, profile.syncedAt, profile.source, profile.currentRank ?? null, profile.rankedRankName ?? null, profile.rankedElo ?? null);
    const insert = db.prepare("INSERT INTO inventory(brawler_id, json) VALUES (?, ?)");
    profile.brawlers.forEach(b => insert.run(b.id, JSON.stringify(b)));
  });
  tx();
}

export function savePlayerReference(profile: Pick<PlayerProfile, "tag" | "name">) {
  db.prepare("INSERT INTO saved_players(tag, name, last_used) VALUES (?, ?, ?) ON CONFLICT(tag) DO UPDATE SET name=excluded.name, last_used=excluded.last_used")
    .run(profile.tag, profile.name, new Date().toISOString());
}

export function getSavedPlayers(): SavedPlayer[] {
  return (db.prepare("SELECT tag, name, last_used lastUsed FROM saved_players ORDER BY last_used DESC").all() as SavedPlayer[])
    .map(player => ({ ...player, tag: safeText(player.tag), name: displayName(player.name) }));
}

export function updateBrawler(brawler: InventoryBrawler) {
  db.prepare("INSERT INTO inventory(brawler_id, json) VALUES (?, ?) ON CONFLICT(brawler_id) DO UPDATE SET json=excluded.json")
    .run(brawler.id, JSON.stringify(brawler));
}

export function getBrawlerCatalog(): BrawlerCatalogEntry[] {
  return db.prepare("SELECT json FROM brawler_catalog ORDER BY brawler_id").all().map((row: any) => {
    const brawler = JSON.parse(row.json);
    return { ...brawler, name: displayName(brawler.name), role: displayName(brawler.role), imageUrl: brawlerImageUrl(brawler.id) };
  });
}

export function replaceBrawlerCatalog(catalog: BrawlerCatalogEntry[]) {
  const tx = db.transaction(() => {
    db.prepare("DELETE FROM brawler_catalog").run();
    const insert = db.prepare("INSERT INTO brawler_catalog(brawler_id, json) VALUES (?, ?)");
    catalog.forEach(brawler => insert.run(brawler.id, JSON.stringify(brawler)));
  });
  tx();
}

export function getTeamProfiles(): PlayerProfile[] {
  const row = db.prepare("SELECT value FROM settings WHERE key='team_profiles'").get() as { value: string } | undefined;
  try { return row ? (JSON.parse(row.value) as PlayerProfile[]).map(profile => ({ ...profile, tag: safeText(profile.tag), name: displayName(profile.name), rankedRankName: safeText(profile.rankedRankName) || undefined, brawlers: profile.brawlers.map(sanitizeBrawler) })) : []; } catch { return []; }
}

export function replaceTeamProfiles(profiles: PlayerProfile[]) {
  db.prepare("INSERT INTO settings(key, value) VALUES ('team_profiles', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
    .run(JSON.stringify(profiles.slice(0, 2)));
}

export function getSeasonMaxedBrawlers(): number[] {
  const row = db.prepare("SELECT value FROM settings WHERE key='cli_season_maxed_brawlers'").get() as { value: string } | undefined;
  try { return row ? JSON.parse(row.value).filter(Number.isFinite) : []; } catch { return []; }
}

export function replaceSeasonMaxedBrawlers(ids: number[]) {
  db.prepare("INSERT INTO settings(key, value) VALUES ('cli_season_maxed_brawlers', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
    .run(JSON.stringify([...new Set(ids.filter(Number.isFinite))]));
}

export function getAutomaticSeasonMaxedBrawlers(): number[] {
  const row = db.prepare("SELECT value FROM settings WHERE key='automatic_season_maxed_brawlers'").get() as { value: string } | undefined;
  try { return row ? JSON.parse(row.value).filter(Number.isFinite) : []; } catch { return []; }
}

export function replaceAutomaticSeasonMaxedBrawlers(ids: number[], source = "official-release-notes") {
  const tx = db.transaction(() => {
    db.prepare("INSERT INTO settings(key, value) VALUES ('automatic_season_maxed_brawlers', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
      .run(JSON.stringify([...new Set(ids.filter(Number.isFinite))]));
    db.prepare("INSERT INTO settings(key, value) VALUES ('automatic_season_maxed_source', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
      .run(JSON.stringify({ source, syncedAt: new Date().toISOString() }));
  });
  tx();
}

export function getAutomaticSeasonMaxedSource(): { source: string; syncedAt: string } | null {
  const row = db.prepare("SELECT value FROM settings WHERE key='automatic_season_maxed_source'").get() as { value: string } | undefined;
  try {
    if (!row) return null;
    const value = JSON.parse(row.value);
    return { source: safeText(value.source), syncedAt: safeText(value.syncedAt) };
  } catch { return null; }
}

export function getMaps(): GameMap[] {
  return db.prepare("SELECT json FROM maps ORDER BY id").all().map((row: any) => {
    const map = JSON.parse(row.json) as GameMap;
    return { ...map, name: displayName(map.name), mode: displayName(map.mode) };
  });
}

export function getMapsWithRankedEvidence(now = Date.now()): GameMap[] {
  const evidence = db.prepare("SELECT map_id mapId, MAX(battle_time) battleTime FROM observed_battles WHERE map_id IS NOT NULL GROUP BY map_id").all() as RankedMapEvidence[];
  const windowDays = Number(process.env.RANKED_MAP_EVIDENCE_DAYS ?? 7);
  return applyRecentRankedMapEvidence(getMaps(), evidence, now, Number.isFinite(windowDays) ? windowDays : 7);
}

export function replaceMaps(maps: GameMap[]) {
  const tx = db.transaction(() => {
    db.prepare("DELETE FROM maps").run();
    const insert = db.prepare("INSERT INTO maps(id, json) VALUES (?, ?)");
    maps.forEach(map => insert.run(map.id, JSON.stringify(map)));
  });
  tx();
}

export function getActiveSnapshot() {
  const row = db.prepare("SELECT * FROM meta_snapshots WHERE active=1 ORDER BY generated_at DESC LIMIT 1").get() as any;
  if (!row) return null;
  const age = Date.now() - Date.parse(row.generated_at);
  return { id: safeText(row.id), generatedAt: row.generated_at, patchVersion: safeText(row.patch_version), sources: (JSON.parse(row.sources) as unknown[]).map(safeText), stale: age > 7 * 864e5 };
}

export function getMetaStats(snapshotId?: string): MapMeta[] {
  const id = snapshotId ?? getActiveSnapshot()?.id;
  if (!id) return [];
  return db.prepare("SELECT json FROM meta_stats WHERE snapshot_id=?").all(id).map((row: any) => JSON.parse(row.json));
}

export function saveSnapshot(id: string, patch: string, sources: string[], stats: MapMeta[]) {
  const tx = db.transaction(() => {
    db.prepare("UPDATE meta_snapshots SET active=0").run();
    db.prepare("INSERT INTO meta_snapshots(id, generated_at, patch_version, sources, active) VALUES (?, ?, ?, ?, 1)")
      .run(id, new Date().toISOString(), patch, JSON.stringify(sources));
    const insert = db.prepare("INSERT INTO meta_stats(snapshot_id, map_id, brawler_id, json) VALUES (?, ?, ?, ?)");
    stats.forEach(s => insert.run(id, s.mapId ?? null, s.brawlerId, JSON.stringify(s)));
  });
  tx();
}

export function getMatches(): RankedMatch[] {
  return db.prepare("SELECT json FROM matches ORDER BY played_at DESC").all().map((row: any) => {
    const match = JSON.parse(row.json) as RankedMatch;
    return { ...match, mapName: displayName(match.mapName), mode: displayName(match.mode), brawlerName: displayName(match.brawlerName), notes: match.notes ? safeText(match.notes) : undefined };
  });
}

export function saveMatches(matches: RankedMatch[]) {
  const insert = db.prepare("INSERT OR IGNORE INTO matches(id, played_at, map_id, brawler_id, result, json) VALUES (?, ?, ?, ?, ?, ?)");
  const tx = db.transaction(() => matches.forEach(m => insert.run(m.id, m.playedAt, m.mapId, m.brawlerId, m.result, JSON.stringify(m))));
  tx();
}

export function saveDraft(id: string, draft: unknown) {
  db.prepare("INSERT INTO drafts(id, created_at, json) VALUES (?, ?, ?)").run(id, new Date().toISOString(), JSON.stringify(draft));
}

export function updateDraftOutcome(id: string, outcome: unknown) {
  db.prepare("UPDATE drafts SET outcome=? WHERE id=?").run(JSON.stringify(outcome), id);
}

export function enqueueCollectorTags(tags: string[], priority = 0) {
  const insert = db.prepare("INSERT INTO collector_players(tag, priority, next_poll) VALUES (?, ?, ?) ON CONFLICT(tag) DO UPDATE SET priority=MAX(priority, excluded.priority)");
  const tx = db.transaction(() => [...new Set(tags.map(tag => tag.toUpperCase()))].forEach(tag => insert.run(tag, priority, new Date().toISOString())));
  tx();
}

export function getCollectorBatch(limit = 20) {
  return db.prepare("SELECT tag FROM collector_players WHERE next_poll IS NULL OR next_poll <= ? ORDER BY priority DESC, COALESCE(last_polled, '') ASC LIMIT ?")
    .all(new Date().toISOString(), limit).map((row: any) => row.tag as string);
}

export function markCollectorPolled(tag: string, delayMinutes = 20) {
  db.prepare("UPDATE collector_players SET last_polled=?, next_poll=? WHERE tag=?").run(new Date().toISOString(), new Date(Date.now() + delayMinutes * 60_000).toISOString(), tag);
}

export function saveObservedBattle(battle: { id: string; battleTime: string; mapId?: number; mapName: string; mode: string; [key: string]: unknown }) {
  return db.prepare("INSERT OR IGNORE INTO observed_battles(id, battle_time, map_id, map_name, mode, json) VALUES (?, ?, ?, ?, ?, ?)")
    .run(battle.id, battle.battleTime, battle.mapId ?? null, battle.mapName, battle.mode, JSON.stringify(battle)).changes > 0;
}

export function getObservedBattles() {
  return db.prepare("SELECT json FROM observed_battles ORDER BY battle_time DESC").all().map((row: any) => JSON.parse(row.json));
}

export function replaceExternalMeta(provider: string, stats: MapMeta[]) {
  const tx = db.transaction(() => {
    db.prepare("DELETE FROM external_meta WHERE provider=?").run(provider);
    const insert = db.prepare("INSERT INTO external_meta(provider, map_id, brawler_id, rank, json, updated_at) VALUES (?, ?, ?, ?, ?, ?)");
    const now = new Date().toISOString();
    stats.forEach(stat => insert.run(provider, stat.mapId, stat.brawlerId, stat.rank ?? "", JSON.stringify(stat), now));
  });
  tx();
}

export function getExternalMeta(provider?: string): MapMeta[] {
  const rows = provider ? db.prepare("SELECT json FROM external_meta WHERE provider=?").all(provider) : db.prepare("SELECT json FROM external_meta").all();
  return rows.map((row: any) => JSON.parse(row.json));
}

export function getCollectorStatus() {
  const queue = db.prepare("SELECT COUNT(*) count, SUM(CASE WHEN last_polled IS NOT NULL THEN 1 ELSE 0 END) polled FROM collector_players").get() as any;
  const battles = db.prepare("SELECT COUNT(*) count, MAX(battle_time) latest FROM observed_battles").get() as any;
  const providers = db.prepare("SELECT provider, COUNT(*) rows, MAX(updated_at) updatedAt FROM external_meta GROUP BY provider").all();
  return { queuedPlayers: queue.count ?? 0, polledPlayers: queue.polled ?? 0, observedBattles: battles.count ?? 0, latestBattle: battles.latest, providers };
}

const backupColumns = {
  settings: ["key", "value"],
  profile: ["tag", "name", "trophies", "synced_at", "source", "current_rank", "ranked_rank_name", "ranked_elo"],
  inventory: ["brawler_id", "json"],
  brawler_catalog: ["brawler_id", "json"],
  maps: ["id", "json"],
  meta_snapshots: ["id", "generated_at", "patch_version", "sources", "active"],
  meta_stats: ["snapshot_id", "map_id", "brawler_id", "json"],
  matches: ["id", "played_at", "map_id", "brawler_id", "result", "json"],
  drafts: ["id", "created_at", "outcome", "json"],
  collector_players: ["tag", "priority", "last_polled", "next_poll"],
  observed_battles: ["id", "battle_time", "map_id", "map_name", "mode", "json"],
  external_meta: ["provider", "map_id", "brawler_id", "rank", "json", "updated_at"],
  saved_players: ["tag", "name", "last_used"]
} as const;
const backupTables = Object.keys(backupColumns) as Array<keyof typeof backupColumns>;
const optionalLegacyTables = new Set<keyof typeof backupColumns>(["saved_players", "brawler_catalog"]);
const MAX_BACKUP_ROWS = 250_000;

export function exportBackup() {
  return { version: 2, exportedAt: new Date().toISOString(), tables: Object.fromEntries(backupTables.map(table => [table, db.prepare(`SELECT * FROM ${table}`).all()])) };
}

export function restoreBackup(backup: any) {
  if (![1, 2].includes(backup?.version) || !backup?.tables || typeof backup.tables !== "object") throw new Error("Unsupported DraftLab backup format.");
  let totalRows = 0;
  const tx = db.transaction(() => {
    for (const table of backupTables) {
      const rows = backup.tables[table] ?? (optionalLegacyTables.has(table) ? [] : undefined);
      if (!Array.isArray(rows)) throw new Error(`Backup is missing ${table}.`);
      totalRows += rows.length;
      if (rows.length > MAX_BACKUP_ROWS || totalRows > MAX_BACKUP_ROWS) throw new Error("Backup contains too many rows.");
      db.prepare(`DELETE FROM ${table}`).run();
      for (const row of rows) {
        if (!row || typeof row !== "object" || Array.isArray(row)) throw new Error(`Backup contains an invalid ${table} row.`);
        const allowed = backupColumns[table] as readonly string[];
        const supplied = Object.keys(row);
        if (supplied.some(key => !allowed.includes(key))) throw new Error(`Backup contains an unknown ${table} column.`);
        const keys = allowed.filter(key => Object.hasOwn(row, key));
        if (!keys.length) continue;
        const columns = keys.map(key => `"${key}"`).join(",");
        const placeholders = keys.map(() => "?").join(",");
        db.prepare(`INSERT INTO ${table} (${columns}) VALUES (${placeholders})`).run(...keys.map(key => row[key]));
      }
    }
    if (!Array.isArray(backup.tables.brawler_catalog)) {
      const insert = db.prepare("INSERT INTO brawler_catalog(brawler_id, json) VALUES (?, ?)");
      (db.prepare("SELECT json FROM inventory").all() as Array<{ json: string }>).forEach(row => {
        const brawler = JSON.parse(row.json) as InventoryBrawler;
        insert.run(brawler.id, JSON.stringify({ id: brawler.id, name: brawler.name, role: brawler.role, imageUrl: brawler.imageUrl }));
      });
    }
  });
  tx();
}
