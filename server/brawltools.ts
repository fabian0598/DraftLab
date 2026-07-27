import type { GameMap, InventoryBrawler, MapMeta } from "../shared/types.js";
import { displayName, isRankedMode } from "../shared/types.js";
import { getProfile, replaceBrawlerCatalog, replaceExternalMeta, replaceMaps, replaceProfile } from "./db.js";
import { rebuildCombinedSnapshot } from "./collector.js";
import { archetypeFor } from "./sync.js";
import { syncSeasonRotation } from "./season.js";

const API = "https://api.brawltools.net";
const BRAWL_API = "https://api.brawlapi.com";

type CatalogBrawler = { id: number; name: string; className?: string; imageUrl?: string };
type BrawlToolsMap = {
  id: number; name: string; mapUrl?: string; disabled?: boolean; ranked?: boolean; totalMatches?: number; popularity?: number;
  gameMode?: { name?: string }; winRateHigh?: Array<{ brawlerId: number; brawlerName?: string; winRate: number }>; winRateLow?: Array<{ brawlerId: number; brawlerName?: string; winRate: number }>;
};

function headers(): Record<string, string> {
  const token = process.env.BRAWLTOOLS_API_KEY;
  return token ? { Accept: "application/json", Authorization: `Bearer ${token}` } : { Accept: "application/json" };
}

async function request<T>(path: string): Promise<T> {
  const response = await fetch(`${API}${path}`, { headers: headers(), signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`BrawlTools ${path} failed (${response.status}).`);
  const body = await response.json() as any;
  return (body?.data ?? body) as T;
}

async function requestCatalog(): Promise<CatalogBrawler[]> {
  try {
    const response = await fetch(`${BRAWL_API}/v1/brawlers`, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error(`BrawlAPI catalog failed (${response.status}).`);
    const body = await response.json() as any;
    return (body.list ?? []).map((brawler: any) => ({ id: brawler.id, name: displayName(brawler.name), className: brawler.class?.name, imageUrl: brawler.imageUrl3 }));
  } catch {
    return request<any[]>("/brawlers").then(rows => rows.map(brawler => ({ id: brawler.id, name: displayName(brawler.name), className: brawler.className })));
  }
}

export function normalizeBrawlToolsMaps(rows: BrawlToolsMap[]): GameMap[] {
  return rows.filter(row => Number.isFinite(row.id) && Boolean(row.name)).map(row => {
    const name = displayName(row.name);
    const mode = displayName(row.gameMode?.name ?? "Unknown");
    return {
      id: row.id, externalId: row.id, name, mode, imageUrl: row.mapUrl,
      archetype: archetypeFor(name, mode), ranked: Boolean(row.ranked) && !Boolean(row.disabled) && isRankedMode(mode)
    };
  });
}

export function normalizeBrawlToolsMeta(rows: BrawlToolsMap[], maps: GameMap[], bracket = "high"): MapMeta[] {
  const mapById = new Map(maps.map(map => [map.id, map]));
  return rows.flatMap(row => {
    const map = mapById.get(row.id);
    if (!map || !map.ranked) return [];
    const entries = bracket === "low" ? row.winRateLow : row.winRateHigh;
    return (entries ?? []).flatMap(entry => {
      const winRate = Number(entry.winRate);
      if (!Number.isFinite(entry.brawlerId) || !Number.isFinite(winRate) || winRate < 0 || winRate > 100) return [];
      // `popularity` belongs to the map, not to an individual brawler. BrawlTools
      // does not publish a per-brawler pick rate in this endpoint, so keep it
      // unknown rather than turning a popular map into a false ban signal.
      return [{ mapId: map.id, mapName: map.name, mode: map.mode, archetype: map.archetype, brawlerId: entry.brawlerId, winRate, useRate: null, sampleSize: 0, source: `brawltools-${bracket}` }];
    });
  });
}

export function enrichInventoryFromBrawlTools(inventory: InventoryBrawler[], catalog: CatalogBrawler[]): InventoryBrawler[] {
  const byId = new Map(catalog.map(brawler => [brawler.id, brawler]));
  return inventory.map(brawler => {
    const data = byId.get(brawler.id);
    if (!data) return brawler;
    return {
      ...brawler, name: displayName(data.name || brawler.name), role: displayName(data.className && data.className !== "Unknown" ? data.className : brawler.role),
      imageUrl: data.imageUrl ?? `https://cdn.brawltools.net/brawlers/emoji/${data.id}.png`
    };
  });
}

export async function syncBrawlTools() {
  const [rawBrawlers, rawMaps] = await Promise.all([requestCatalog(), request<BrawlToolsMap[]>("/maps")]);
  const maps = normalizeBrawlToolsMaps(rawMaps);
  if (!maps.length) throw new Error("BrawlTools returned no recognizable maps.");
  const rankedMaps = maps.filter(map => map.ranked);
  if (!rankedMaps.length) throw new Error("BrawlTools returned no active Ranked maps; the current local catalog was retained.");
  const high = normalizeBrawlToolsMeta(rawMaps, maps, "high");
  const low = normalizeBrawlToolsMeta(rawMaps, maps, "low");
  const stats = [...high, ...low];
  if (!stats.length) throw new Error("BrawlTools returned no usable active-map brawler statistics; the previous snapshot was retained.");
  replaceMaps(maps);
  replaceBrawlerCatalog(rawBrawlers.map(brawler => ({ id: brawler.id, name: brawler.name, role: brawler.className ?? "Unknown", imageUrl: brawler.imageUrl })));
  const profile = getProfile();
  if (profile) replaceProfile({ ...profile, brawlers: enrichInventoryFromBrawlTools(profile.brawlers, rawBrawlers), syncedAt: new Date().toISOString() });
  replaceExternalMeta("brawltools", []);
  replaceExternalMeta("brawltools-high", high);
  replaceExternalMeta("brawltools-low", low);
  const snapshotRows = rebuildCombinedSnapshot();
  const seasonRotation = await syncSeasonRotation(rawBrawlers.map(brawler => ({ id: brawler.id, name: brawler.name, role: brawler.className ?? "Unknown", imageUrl: brawler.imageUrl })))
    .catch(error => ({ warning: error instanceof Error ? error.message : String(error) }));
  return { maps: maps.length, rankedMaps: rankedMaps.length, brawlers: rawBrawlers.length, imported: stats.length, brackets: ["low", "high"], snapshotRows, seasonRotation };
}

export function brawlToolsConfigured() { return true; }
