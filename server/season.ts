import type { BrawlerCatalogEntry } from "../shared/types.js";
import { replaceAutomaticSeasonMaxedBrawlers } from "./db.js";

const RELEASE_NOTES = "https://supercell.com/en/games/brawlstars/blog/";

const textFromHtml = (html: string) => html
  .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
  .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
  .replace(/<\/(?:p|li|h[1-6]|div|section)>|<br\s*\/?>/gi, "\n")
  .replace(/<[^>]+>/g, " ")
  .replace(/&nbsp;|&#160;/gi, " ").replace(/&amp;/gi, "&").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
  .replace(/&#(\d+);/g, (_match, code) => String.fromCodePoint(Number(code)))
  .replace(/[ \t]+/g, " ").replace(/\n\s+/g, "\n");

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function parseSeasonRotations(html: string, catalog: BrawlerCatalogEntry[]) {
  const text = textFromHtml(html);
  const markers = [...text.matchAll(/\bseason\s*([12])\b/gi)].map(match => ({ season: Number(match[1]), index: match.index! }));
  const rotations = new Map<number, number[]>();
  for (const marker of markers) {
    if (rotations.has(marker.season)) continue;
    const end = markers.find(candidate => candidate.index > marker.index)?.index ?? text.length;
    const section = text.slice(marker.index, end);
    const rotation = /free\s+brawler\s+rotation\s*:?[\s\S]{0,700}/i.exec(section)?.[0];
    if (!rotation) continue;
    const found = catalog.flatMap(brawler => {
      const match = new RegExp(`(?<![\\p{L}\\p{N}])${escape(brawler.name)}(?![\\p{L}\\p{N}])`, "iu").exec(rotation);
      return match ? [{ id: brawler.id, index: match.index }] : [];
    }).sort((a, b) => a.index - b.index).slice(0, 3).map(item => item.id);
    if (found.length === 3) rotations.set(marker.season, found);
  }
  return rotations;
}

function publicationDate(html: string) {
  const value = /["']datePublished["']\s*:\s*["']([^"']+)/i.exec(html)?.[1]
    ?? /<time[^>]+datetime=["']([^"']+)/i.exec(html)?.[1];
  const parsed = Date.parse(value ?? "");
  return Number.isFinite(parsed) ? parsed : Date.now();
}

export function activeSeasonNumber(html: string, now = Date.now()) {
  const forced = Number(process.env.RANKED_SEASON_NUMBER);
  if (forced === 1 || forced === 2) return forced;
  return now - publicationDate(html) < 35 * 864e5 ? 1 : 2;
}

async function latestReleaseNotesUrl() {
  if (process.env.RANKED_RELEASE_NOTES_URL) return process.env.RANKED_RELEASE_NOTES_URL;
  const response = await fetch(RELEASE_NOTES, { headers: { Accept: "text/html" }, signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`Official release-notes index failed (${response.status}).`);
  const html = await response.text();
  const links = [...html.matchAll(/href=["']([^"']*\/brawlstars\/blog\/(?:release-notes|game-updates)\/[^"'#?]+\/?)["']/gi)]
    .map(match => new URL(match[1], RELEASE_NOTES).href);
  const url = links.find(candidate => candidate !== RELEASE_NOTES);
  if (!url) throw new Error("Could not find the latest official Brawl Stars release notes.");
  return url;
}

export async function syncSeasonRotation(catalog: BrawlerCatalogEntry[]) {
  const url = await latestReleaseNotesUrl();
  const response = await fetch(url, { headers: { Accept: "text/html" }, signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`Official release notes failed (${response.status}).`);
  const html = await response.text();
  const rotations = parseSeasonRotations(html, catalog);
  const season = activeSeasonNumber(html);
  const ids = rotations.get(season);
  if (ids?.length !== 3) throw new Error(`Official release notes did not contain a valid three-brawler Season ${season} rotation.`);
  replaceAutomaticSeasonMaxedBrawlers(ids, url);
  return { season, ids, names: ids.map(id => catalog.find(brawler => brawler.id === id)?.name ?? String(id)), source: url };
}

export const testing = { textFromHtml, publicationDate };
