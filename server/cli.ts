#!/usr/bin/env node
import fs from "node:fs";
import * as readline from "node:readline";
import path from "node:path";
import type { DraftFormat, DraftState, GameMap, PlayerProfile, RankTier, Recommendation } from "../shared/types.js";
import { highestRankTier, isRankedMode, rankFormat, requiredPower, safeText } from "../shared/types.js";
import { getActiveSnapshot, getAutomaticSeasonMaxedBrawlers, getAutomaticSeasonMaxedSource, getBrawlerCatalog, getMapsWithRankedEvidence as getMaps, getMatches, getMetaStats, getProfile, getSavedPlayers, getSeasonMaxedBrawlers, getTeamProfiles, replaceSeasonMaxedBrawlers, replaceTeamProfiles } from "./db.js";
import { syncBrawlTools } from "./brawltools.js";
import { collectorStatus, rebuildCombinedSnapshot, runOfficialCollector } from "./collector.js";
import { buffyRequirement, missingBuffies } from "./buffies.js";
import { recommend } from "./scoring.js";
import { syncProfile, syncTeamProfiles } from "./sync.js";
import { analyzePostGame, fetchLatestMapBattle } from "./postgame.js";

try { process.loadEnvFile?.(process.env.DRAFTLAB_ENV_FILE ?? ".env"); } catch { /* .env is optional. */ }

const esc = "\x1b[";
const tone = (code: string, text: string) => `${esc}${code}m${text}${esc}0m`;
const orange = (text: string) => tone("38;5;208", text);
const purple = (text: string) => tone("38;5;141", text);
const dim = (text: string) => tone("2", text);
const bold = (text: string) => tone("1", text);
const green = (text: string) => tone("38;5;114", text);
const red = (text: string) => tone("38;5;203", text);
const clear = `${esc}2J${esc}H`;
const enter = (key: readline.Key) => key.name === "return" || key.name === "enter";
const printable = (text: string | undefined, key: readline.Key) => Boolean(text && !key.ctrl && !key.meta && !/[\x00-\x1f\x7f]/.test(text));
const tag = (value: unknown) => `#${safeText(value).toUpperCase().replace(/[^A-Z0-9]/g, "")}`;
const pct = (value: number | null) => value == null ? "—" : `${value.toFixed(1)}%`;
const clampText = (value: string, width: number) => value.length > width ? `${value.slice(0, Math.max(0, width - 1))}…` : value;
const plain = (value: string) => value.replace(/\x1b\[[\d;]*m/g, "");
const pad = (value: string, width: number) => plain(value).length > width ? clampText(plain(value), width) : value + " ".repeat(width - plain(value).length);
const version = process.env.DRAFTLAB_VERSION ?? "0.1.0";

function initializeConfig() {
  const target = path.resolve(process.env.DRAFTLAB_ENV_FILE ?? ".env");
  const force = process.argv.includes("--force");
  if (fs.existsSync(target) && !force) {
    console.log(`DraftLab configuration already exists:\n\n  ${target}\n\nUse "draftlab init --force" to replace it.`);
    return;
  }
  const example = ["config.example", ".env.example"].map(file => path.resolve(file)).find(file => fs.existsSync(file));
  const fallback = [
    "SUPERCELL_API_TOKEN=",
    "BRAWLTOOLS_API_KEY=",
    "COLLECTOR_ENABLED=true",
    "COLLECTOR_INTERVAL_MINUTES=20",
    "COLLECTOR_BATCH_SIZE=20",
    "META_WINDOW_DAYS=35",
    "META_HALF_LIFE_DAYS=14",
    "RANKED_MAP_EVIDENCE_DAYS=7",
    "META_PATCH_CUTOFF=",
    "RANKED_RELEASE_NOTES_URL=",
    "RANKED_SEASON_NUMBER="
  ].join("\n") + "\n";
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, example ? fs.readFileSync(example, "utf8") : fallback, { mode: 0o600 });
  if (process.platform !== "win32") fs.chmodSync(target, 0o600);
  console.log(`DraftLab configuration created:\n\n  ${target}\n\nAdd a Supercell API token to enable the official collector. Existing defaults work with BrawlTools.`);
}

let terminalActive = false;
function cleanup() {
  if (!terminalActive) return;
  terminalActive = false;
  if (process.stdin.isTTY) process.stdin.setRawMode(false);
  process.stdin.pause();
  process.stdout.write(`${esc}?25h${esc}?1049l`);
}

function screen(step: "data" | "team" | "match", title: string, body: string[], footer = "") {
  const steps = (["data", "team", "match"] as const).map(value => value === step ? orange(bold(value.toUpperCase())) : dim(value.toUpperCase())).join(dim("  /  "));
  process.stdout.write(`${clear}${orange("◆")} ${bold("DRAFTLAB")}  ${steps}\n\n${bold(title)}\n${body.join("\n")}${footer ? `\n\n${dim(footer)}` : ""}`);
}

function keys<T>(draw: () => void, handle: (text: string | undefined, key: readline.Key, done: (value: T) => void) => void) {
  return new Promise<T>(resolve => {
    let finished = false;
    const done = (value: T) => { finished = true; process.stdin.off("keypress", listener); resolve(value); };
    const listener = (text: string | undefined, key: readline.Key) => {
      if (key.ctrl && key.name === "c") { process.stdin.off("keypress", listener); cleanup(); process.stdout.write("\n"); process.exit(0); }
      handle(text, key, done); if (!finished) draw();
    };
    process.stdin.on("keypress", listener);
    draw();
  });
}

type Choice<T> = { value: T; label: string; description: string };
async function choose<T>(title: string, choices: Choice<T>[]) {
  let active = 0;
  return keys<T>(() => screen("data", title, choices.flatMap((choice, index) => [
    `${index === active ? orange("❯") : " "} ${index === active ? bold(choice.label) : choice.label}`,
    `  ${dim(choice.description)}`
  ]), "↑/↓ or Tab to move  •  Enter to confirm  •  Ctrl+C to quit"), (_text, key, done) => {
    if (["down", "tab"].includes(key.name ?? "")) active = (active + 1) % choices.length;
    if (key.name === "up") active = (active - 1 + choices.length) % choices.length;
    if (enter(key)) done(choices[active].value);
  });
}

async function pause(step: "data" | "team" | "match", title: string, body: string[]) {
  await keys<void>(() => screen(step, title, body, "Enter to continue"), (_text, key, done) => { if (enter(key)) done(); });
}

async function waitFor<T>(step: "data" | "team" | "match", label: string, work: Promise<T>) {
  const frames = ["◐", "◓", "◑", "◒"]; let frame = 0;
  const draw = () => screen(step, label, [`${orange(frames[frame++ % frames.length])}  Working…`]);
  draw(); const timer = setInterval(draw, 90);
  try { return await work; } finally { clearInterval(timer); }
}

async function loadData() {
  const snapshot = getActiveSnapshot();
  const source = await choose("Load data", [
    { value: "cache", label: "Use local snapshot", description: `${getMaps().filter(map => map.ranked).length} Ranked maps • ${(snapshot?.sources ?? ["bundled data"]).join(" + ")}` },
    { value: "brawltools", label: "Refresh BrawlTools", description: "Live Ranked maps, brawler catalog and map meta" },
    { value: "combined", label: "BrawlTools + official collector", description: process.env.SUPERCELL_API_TOKEN ? "Combine live meta with observed Ranked battles" : "Requires SUPERCELL_API_TOKEN in .env" }
  ] as Choice<"cache" | "brawltools" | "combined">[]);
  try {
    if (source === "cache" && snapshot?.patchVersion !== "evidence-v2" && snapshot?.sources.some((item: string) => /brawltools|official-collector/i.test(item))) rebuildCombinedSnapshot();
    if (source !== "cache") await waitFor("data", "Refreshing Ranked data", (async () => {
      await syncBrawlTools();
      if (source === "combined") await runOfficialCollector();
    })());
    const active = getActiveSnapshot();
    await pause("data", "Data ready", [
      `${green("●")} ${getMaps().filter(map => map.ranked).length} Ranked maps`,
      `${green("●")} ${getMetaStats().length} meta rows`,
      `${green("●")} ${(active?.sources ?? ["local snapshot"]).join(" + ")}`
    ]);
  } catch (error) {
    await pause("data", "Could not load that source", [red(error instanceof Error ? error.message : String(error)), "Your previous local snapshot is still safe."]);
    return loadData();
  }
}

function knownPlayers() {
  const map = new Map<string, { tag: string; name: string }>();
  [getProfile(), ...getTeamProfiles(), ...getSavedPlayers()].filter(Boolean).forEach(player => {
    const playerTag = tag(player!.tag);
    if (playerTag !== "#") map.set(playerTag, { tag: playerTag, name: player!.name || "Unknown player" });
  });
  return [...map.values()];
}

async function chooseTeam() {
  const known = knownPlayers(); let query = ""; let active = 0; const selected: Array<{ tag: string; name: string }> = [];
  const matches = () => known.filter(player => !selected.some(item => item.tag === player.tag)
    && `${player.name} ${player.tag}`.toLowerCase().includes(query.toLowerCase())).slice(0, 6);
  return keys<string[]>(() => {
    const rows = selected.map((player, index) => `${green("✓")} ${index + 1}. ${bold(player.name)}  ${purple(player.tag)}`);
    if (!rows.length) rows.push(dim("No players selected yet"));
    const suggestions = matches(); const finish = !query && selected.length > 0; const offset = finish ? 1 : 0;
    screen("team", "Choose 1–3 players", [
      ...rows, "",
      `${dim("Search gamer tag or name")}  ${query}${orange("▌")}`, "",
      ...(finish ? [`${active === 0 ? orange("❯") : " "} ${bold(`Start with ${selected.length} player${selected.length === 1 ? "" : "s"}`)}  ${dim("leave remaining slots empty")}`] : []),
      ...suggestions.map((player, index) => `${index + offset === active ? orange("❯") : " "} ${bold(player.name)}  ${dim(player.tag)}`),
      ...(query && !suggestions.length ? [`${active === 0 ? orange("❯") : " "} ${orange("+")} Add ${bold(tag(query))}`] : [])
    ], "↑/↓ or Tab moves  •  Enter confirms highlighted row  •  Type to search  •  Backspace removes");
  }, (text, key, done) => {
    const suggestions = matches(); const finish = !query && selected.length > 0; const offset = finish ? 1 : 0;
    const choiceCount = offset + Math.max(suggestions.length, query && !suggestions.length ? 1 : 0);
    if (["down", "tab"].includes(key.name ?? "") && choiceCount) { active = (active + 1) % choiceCount; return; }
    if (key.name === "up" && choiceCount) { active = (active - 1 + choiceCount) % choiceCount; return; }
    if (key.name === "backspace") {
      if (query) query = query.slice(0, -1); else selected.pop();
      active = 0; return;
    }
    if (enter(key)) {
      if (finish && active === 0) return done(selected.map(player => player.tag));
      const existing = suggestions[active - offset];
      const player = existing ?? (query.trim().length >= 3 ? { tag: tag(query), name: "New player" } : undefined);
      if (player && !selected.some(item => item.tag === player.tag)) selected.push(player);
      query = ""; active = 0;
      if (selected.length === 3) done(selected.map(item => item.tag));
      return;
    }
    if (printable(text, key)) { query += text; active = 0; }
  });
}

async function setupTeam() {
  const selected = await chooseTeam();
  const previous = [getProfile(), ...getTeamProfiles()].filter(Boolean) as PlayerProfile[];
  try {
    await waitFor("team", "Loading player loadouts", (async () => {
      if (tag(getProfile()?.tag ?? "") !== selected[0]) await syncProfile(selected[0]);
      const teammateTags = selected.slice(1);
      const reusable = teammateTags.map(playerTag => previous.find(player => tag(player.tag) === playerTag));
      if (!teammateTags.length) replaceTeamProfiles([]);
      else if (reusable.every(Boolean)) replaceTeamProfiles(reusable as PlayerProfile[]);
      else await syncTeamProfiles(teammateTags);
    })());
    const team = [getProfile(), ...getTeamProfiles()].filter(Boolean) as PlayerProfile[];
    await pause("team", "Team saved", team.map((player, index) => `${green("✓")} ${index + 1}. ${bold(player.name)}  ${purple(player.tag)}`));
    return team;
  } catch (error) {
    await pause("team", "Could not load that team", [red(error instanceof Error ? error.message : String(error)), "Check the gamer tags or choose an already loaded player."]);
    return setupTeam();
  }
}

const search = <T>(rows: T[], query: string, text: (row: T) => string) => {
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  return rows.filter(row => terms.every(term => text(row).toLowerCase().includes(term)));
};

type MapAction = GameMap | ":team" | ":data" | ":refresh" | ":maxed" | ":quit";
async function chooseMap(team: PlayerProfile[]): Promise<MapAction> {
  const maps = getMaps().filter(map => map.ranked && isRankedMode(map.mode)).sort((a, b) => a.name.localeCompare(b.name));
  const commands: Array<{ value: Exclude<MapAction, GameMap>; label: string; description: string }> = [
    { value: ":team", label: ":team", description: "change selected players" },
    { value: ":data", label: ":data", description: "reload map and meta data" },
    { value: ":refresh", label: ":refresh", description: "refresh player ranks and loadouts" },
    { value: ":maxed", label: ":maxed", description: "manage season-maxed brawlers" },
    { value: ":quit", label: ":quit", description: "exit DraftLab" }
  ];
  type PromptChoice = { value: MapAction; label: string; description: string };
  let query = ""; let completionBase: string | undefined; let active = 0; let offset = 0;
  const matches = (): PromptChoice[] => {
    const value = completionBase ?? query;
    if (value.trimStart().startsWith(":")) return commands.filter(command => command.label.startsWith(value.trim().toLowerCase()));
    return search(maps, value, map => `${map.name} ${map.mode}`).map(map => ({ value: map, label: map.name, description: map.mode }));
  };
  return keys<MapAction>(() => {
    const found = matches(); const pageSize = Math.max(5, (process.stdout.rows ?? 28) - 14);
    if (found.length) active = Math.max(0, Math.min(active, found.length - 1)); else { active = 0; offset = 0; }
    if (active < offset) offset = active;
    if (active >= offset + pageSize) offset = active - pageSize + 1;
    offset = Math.max(0, Math.min(offset, Math.max(0, found.length - pageSize)));
    const visible = found.slice(offset, offset + pageSize);
    screen("match", "Find the map", [
      `${orange("❯")} ${query}${orange("▌")}`,
      "",
      ...(offset ? [dim(`  ↑ ${offset} more above`)] : []),
      ...visible.map((choice, index) => `${index + offset === active ? orange("❯") : " "} ${bold(pad(choice.label, 24))} ${dim(`– ${choice.description}`)}`),
      ...(offset + visible.length < found.length ? [dim(`  ↓ ${found.length - offset - visible.length} more below`)] : []),
      ...(!found.length ? [dim(query.trimStart().startsWith(":") ? "  No matching commands" : "  No matching Ranked maps")] : []),
      "",
      dim(`Team  ${team.map(player => `${player.name} ${player.tag}`).join("  •  ")}`)
    ], "Type map or mode  •  Tab cycles matches  •  Enter confirms  •  :team  :data  :refresh  :maxed  :quit");
  }, (text, key, done) => {
    const found = matches();
    if (key.name === "tab" && found.length) {
      if (completionBase === undefined) completionBase = query; else active = (active + 1) % found.length;
      query = found[active].label; return;
    }
    if (key.name === "up" && found.length) { active = (active - 1 + found.length) % found.length; if (completionBase !== undefined) query = found[active].label; return; }
    if (key.name === "down" && found.length) { active = (active + 1) % found.length; if (completionBase !== undefined) query = found[active].label; return; }
    if (key.name === "backspace") { completionBase = undefined; query = query.slice(0, -1); active = 0; offset = 0; return; }
    if (enter(key)) {
      const exact = commands.find(command => command.label === query.trim().toLowerCase());
      if (exact) return done(exact.value);
      if (found[active]) done(found[active].value);
      return;
    }
    if (printable(text, key)) { completionBase = undefined; query += text; active = 0; offset = 0; }
  });
}

function seasonTeam(team: PlayerProfile[]) {
  const maxed = new Set([...getSeasonMaxedBrawlers(), ...getAutomaticSeasonMaxedBrawlers(), ...team.flatMap(player => player.brawlers).filter(brawler => brawler.temporary).map(brawler => brawler.id)]);
  const catalog = new Map(getBrawlerCatalog().map(brawler => [brawler.id, brawler]));
  team.flatMap(player => player.brawlers).forEach(brawler => catalog.set(brawler.id, brawler));
  return team.map(player => {
    const brawlers = new Map(player.brawlers.map(brawler => [brawler.id, maxed.has(brawler.id) ? { ...brawler, temporary: true } : brawler]));
    maxed.forEach(id => {
      const brawler = catalog.get(id);
      if (brawler && !brawlers.has(id)) brawlers.set(id, { ...brawler, power: 11, trophies: 0, prestige: 0, temporary: true, owned: { gears: [] } });
    });
    return { ...player, brawlers: [...brawlers.values()] };
  });
}

async function configureSeasonMaxed(team: PlayerProfile[]) {
  const roster = [...new Map([...getBrawlerCatalog(), ...team.flatMap(player => player.brawlers)].map(brawler => [brawler.id, brawler])).values()].sort((a, b) => a.name.localeCompare(b.name));
  const automatic = new Set([...getAutomaticSeasonMaxedBrawlers(), ...team.flatMap(player => player.brawlers).filter(brawler => brawler.temporary).map(brawler => brawler.id)]);
  const selected = new Set(getSeasonMaxedBrawlers()); let query = ""; let active = 0; let offset = 0;
  const enabled = (id: number) => automatic.has(id) || selected.has(id);
  const matches = () => search(roster, query, brawler => brawler.name)
    .sort((a, b) => Number(enabled(b.id)) - Number(enabled(a.id)) || a.name.localeCompare(b.name));
  await keys<void>(() => {
    const found = matches(); const pageSize = Math.max(5, (process.stdout.rows ?? 28) - 14);
    active = Math.max(0, Math.min(active, found.length - 1));
    if (active < offset) offset = active;
    if (active >= offset + pageSize) offset = active - pageSize + 1;
    offset = Math.max(0, Math.min(offset, Math.max(0, found.length - pageSize)));
    const visible = found.slice(offset, offset + pageSize);
    screen("match", "Season-maxed brawlers", [
      `${dim("Search")}  ${query}${orange("▌")}  ${dim(`${found.filter(brawler => enabled(brawler.id)).length} maxed`)}`, "",
      ...(offset ? [dim(`  ↑ ${offset} more above`)] : []),
      ...visible.map((brawler, index) => {
        const row = index + offset; const isEnabled = enabled(brawler.id);
        const source = automatic.has(brawler.id) ? dim("auto") : selected.has(brawler.id) ? purple("manual") : "";
        return `${row === active ? orange("❯") : " "} ${isEnabled ? green("✓") : dim("○")} ${bold(pad(brawler.name, 18))} ${source}`;
      }),
      ...(offset + visible.length < found.length ? [dim(`  ↓ ${found.length - offset - visible.length} more below`)] : []),
      ...(!found.length ? [dim("No matching brawlers")] : [])
    ], "↑/↓ scrolls  •  Maxed stay on top  •  Space toggles manual maxing  •  Enter saves  •  Esc cancels");
  }, (text, key, done) => {
    const found = matches();
    if (key.name === "up" && found.length) active = (active - 1 + found.length) % found.length;
    else if (key.name === "down" && found.length) active = (active + 1) % found.length;
    else if (key.name === "space" && found[active] && !automatic.has(found[active].id)) {
      const id = found[active].id; selected.has(id) ? selected.delete(id) : selected.add(id);
      active = Math.max(0, matches().findIndex(brawler => brawler.id === id));
    } else if (key.name === "backspace") { query = query.slice(0, -1); active = 0; offset = 0; }
    else if (key.name === "escape") done();
    else if (enter(key)) { replaceSeasonMaxedBrawlers([...selected]); done(); }
    else if (printable(text, key)) { query += text; active = 0; offset = 0; }
  });
}

function draftFor(map: GameMap, team: PlayerProfile[]): DraftState {
  return { rank: highestRankTier(team.map(player => player.currentRank)), mapId: map.id, side: "A", pickSlot: 1, phase: "ban", bans: [], allyPicks: [], enemyPicks: [], allyPrePicks: [], allyQueue: team.map(player => player.tag) };
}

function table(headers: string[], widths: number[], rows: string[][]) {
  const line = (cells: string[]) => cells.map((cell, index) => pad(cell, widths[index])).join("  ");
  return [dim(line(headers)), dim(widths.map(width => "─".repeat(width)).join("  ")), ...rows.map(line)];
}

const pickScore = (item: Recommendation) => Math.round((item.breakdown.map * .72 + item.breakdown.loadout * .28) * 10) / 10;
const ready = (item: Recommendation) => item.eligible && Boolean(item.brawler.temporary || (item.loadout.starPower && item.loadout.hypercharge && !missingBuffies(item.brawler).length));
type SortColumn = { label: string; value: (item: Recommendation) => string | number | null };
const sorted = (items: Recommendation[], column: SortColumn, direction: 1 | -1, eligibleFirst = false) => [...items].sort((a, b) => {
  if (eligibleFirst && a.eligible !== b.eligible) return a.eligible ? -1 : 1;
  const left = column.value(a); const right = column.value(b);
  if (left == null) return 1; if (right == null) return -1;
  return (typeof left === "string" && typeof right === "string" ? left.localeCompare(right) : Number(left) - Number(right)) * direction;
});
const sortHeader = (column: SortColumn, index: number, active: number, direction: 1 | -1) => index === active ? orange(`${column.label} ${direction === 1 ? "↑" : "↓"}`) : column.label;

type MatchTables = { bans: Recommendation[]; picks: Recommendation[][]; protectedBy: Map<number, string[]>; rank: RankTier; format: DraftFormat; threshold: number };

export function prepareMatchTables(map: GameMap, team: PlayerProfile[]): MatchTables {
  const draft = draftFor(map, team); const roster = [...new Map(team.flatMap(player => player.brawlers).map(brawler => [brawler.id, brawler])).values()];
  const maps = getMaps(); const stats = getMetaStats(); const matches = getMatches();
  const format = rankFormat(draft.rank); const threshold = requiredPower(draft.rank);
  const picks = team.map(player => recommend({ ...draft, phase: "pick" }, player, maps, stats, matches, "pick", roster, 999, true).recommendations);
  const bans = format === "all-pick" ? [] : recommend(draft, { brawlers: roster }, maps, stats, matches, "ban", roster, 999).recommendations;
  const protectedBy = new Map<number, string[]>();
  team.forEach((player, index) => picks[index]
    .filter(ready).sort((a, b) => pickScore(b) - pickScore(a)).slice(0, 3)
    .forEach(item => protectedBy.set(item.brawler.id, [...(protectedBy.get(item.brawler.id) ?? []), player.name])));
  return { bans, picks, protectedBy, rank: draft.rank, format, threshold };
}

async function banPhase(map: GameMap, tables: MatchTables) {
  const { bans, protectedBy } = tables;
  const columns: SortColumn[] = [
    { label: "Brawler", value: item => item.brawler.name }, { label: "Win", value: item => item.breakdown.map },
    { label: "Use", value: item => item.useRate }, { label: "Score", value: item => item.score }
  ];
  let query = ""; let sort = 3; let direction: 1 | -1 = -1;
  return keys<"picks" | "map">(() => {
    const visible = sorted(search(bans, query, item => item.brawler.name), columns[sort], direction).slice(0, Math.max(5, (process.stdout.rows ?? 28) - 12));
    const protectionWidth = Math.max(14, Math.min(28, (process.stdout.columns ?? 90) - 54));
    screen("match", `${map.name} ${dim(`– ${map.mode}`)}  ${purple("BANS")}  ${dim(`${tables.rank.toUpperCase()} • POWER ${tables.threshold}`)}`, [
      `${orange("❯")} ${query}${orange("▌")}`, "",
      ...table(["", ...columns.map((column, index) => sortHeader(column, index, sort, direction)), "Keep for"], [2, 17, 7, 7, 9, protectionWidth], visible.map(item => {
        const owners = protectedBy.get(item.brawler.id) ?? [];
        return [owners.length ? "◆" : "", bold(item.brawler.name), pct(item.breakdown.map), pct(item.useRate), item.score.toFixed(1), owners.join(", ")];
      })),
      ...(!visible.length ? [dim("No matching brawlers")] : [])
    ], "←/→ chooses sort column  •  ↑/↓ changes direction  •  Type filters  •  ◆ keep for teammate  •  Esc returns to maps  •  Enter picks");
  }, (text, key, done) => {
    if (key.name === "left") { sort = (sort - 1 + columns.length) % columns.length; direction = sort === 0 ? 1 : -1; }
    else if (key.name === "right") { sort = (sort + 1) % columns.length; direction = sort === 0 ? 1 : -1; }
    else if (key.name === "up") direction = 1;
    else if (key.name === "down") direction = -1;
    else if (key.name === "backspace") query = query.slice(0, -1);
    else if (key.name === "escape") done("map");
    else if (enter(key)) done("picks");
    else if (printable(text, key)) query += text;
  });
}

function loadout(item: Recommendation, threshold: number) {
  if (!item.eligible) return red(`LOCKED • P${item.brawler.power} < P${threshold}`);
  if (item.brawler.temporary) return "100% SEASON MAXED";
  const requirement = buffyRequirement(item.brawler.id);
  const buffies = requirement ? `${requirement.kinds.length - missingBuffies(item.brawler).length}/${requirement.kinds.length}` : "–";
  return `${Math.round(item.breakdown.loadout)}% SP${item.loadout.starPower ? "✓" : "·"} HC${item.loadout.hypercharge ? "✓" : "·"} B${buffies} G${item.loadout.gears.length}`;
}

async function pickPhase(map: GameMap, team: PlayerProfile[], tables: MatchTables) {
  const lists = tables.picks; const canReturnToBans = tables.format !== "all-pick";
  const columns: SortColumn[] = [
    { label: "Brawler", value: item => item.brawler.name }, { label: "Win", value: item => item.breakdown.map },
    { label: "Use", value: item => item.useRate }, { label: "Loadout", value: item => item.breakdown.loadout },
    { label: "Score", value: pickScore }
  ];
  let player = 0; let query = ""; let sort = 4; let direction: 1 | -1 = -1;
  return keys<"done" | "back">(() => {
    const visible = sorted(search(lists[player], query, item => item.brawler.name), columns[sort], direction, true).slice(0, Math.max(5, (process.stdout.rows ?? 28) - 13));
    const loadoutWidth = Math.max(22, Math.min(31, (process.stdout.columns ?? 90) - 54));
    const tabs = team.map((member, index) => index === player ? orange(bold(member.name)) : dim(member.name)).join(dim("  /  "));
    const locked = lists[player].filter(item => !item.eligible).length;
    screen("match", `${map.name} ${dim(`– ${map.mode}`)}  ${purple("PICKS")}  ${dim(`${tables.rank.toUpperCase()} • ${tables.format.replaceAll("-", " ").toUpperCase()} • POWER ${tables.threshold}`)}`, [
      `${tabs}${locked ? `  ${red(`× ${locked} below Power ${tables.threshold}`)}` : ""}`, `${orange("❯")} ${query}${orange("▌")}`, "",
      ...table(columns.map((column, index) => sortHeader(column, index, sort, direction)), [17, 7, 7, loadoutWidth, 9], visible.map(item => [
        item.eligible ? bold(item.brawler.name) : `${red("×")} ${dim(bold(item.brawler.name))}`, pct(item.breakdown.map), pct(item.useRate), loadout(item, tables.threshold), item.eligible ? pickScore(item).toFixed(1) : dim("—")
      ])),
      ...(!visible.length ? [dim("No matching brawlers")] : [])
    ], `Tab cycles teammates  •  ←/→ sort column  •  ↑/↓ direction${canReturnToBans ? "  •  Esc returns to bans" : ""}  •  Enter finishes`);
  }, (text, key, done) => {
    if (key.name === "tab") player = (player + 1) % team.length;
    else if (key.name === "left") { sort = (sort - 1 + columns.length) % columns.length; direction = sort === 0 ? 1 : -1; }
    else if (key.name === "right") { sort = (sort + 1) % columns.length; direction = sort === 0 ? 1 : -1; }
    else if (key.name === "up") direction = 1;
    else if (key.name === "down") direction = -1;
    else if (key.name === "backspace") query = query.slice(0, -1);
    else if (key.name === "escape" && canReturnToBans) done("back");
    else if (enter(key)) done("done");
    else if (printable(text, key)) query += text;
  });
}

async function postGameChoice(map: GameMap) {
  const choices = [
    { value: "skip", label: "Continue to the next map", description: "Skip the optional review" },
    { value: "review", label: `Review latest ${map.name} game`, description: "Supercell first • BrawlTools fallback" }
  ] as const;
  let active = 0;
  return keys<(typeof choices)[number]["value"]>(() => screen("match", "Have a great game!", [
    `${orange("◆")} ${bold(map.name)} ${dim(`– ${map.mode}`)}`, `${green("✓")} Draft prep complete`, "", dim("After the game, you can review the latest Ranked match on this map."), "",
    ...choices.flatMap((choice, index) => [`${index === active ? orange("❯") : " "} ${index === active ? bold(choice.label) : choice.label}`, `  ${dim(choice.description)}`])
  ], "↑/↓ or Tab moves  •  Enter confirms"), (_text, key, done) => {
    if (["down", "tab"].includes(key.name ?? "")) active = (active + 1) % choices.length;
    if (key.name === "up") active = (active - 1 + choices.length) % choices.length;
    if (enter(key)) done(choices[active].value);
  });
}

const duration = (seconds?: number) => seconds == null ? "duration unavailable" : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

async function reviewLatestGame(map: GameMap, team: PlayerProfile[], rank: RankTier) {
  const lookup = await waitFor("match", `Finding latest ${map.name} game`, fetchLatestMapBattle(team[0].tag, map));
  if (!lookup.battle) {
    await pause("match", "No matching recent game", [
      `No Ranked ${bold(map.name)} match was found in the recent logs.`,
      lookup.errors.length ? red(lookup.errors.join("  •  ")) : dim(`Checked ${lookup.checked.map(source => source === "supercell" ? "Supercell" : "BrawlTools").join(" and ")}.`)
    ]); return;
  }
  const review = analyzePostGame(lookup.battle, map, [...getBrawlerCatalog(), ...team.flatMap(player => player.brawlers)], getMetaStats(), rank);
  const { battle, overview } = review; const allies = battle.teams[battle.ownTeam]; const enemies = battle.teams[1 - battle.ownTeam];
  const result = battle.result === "victory" ? green("VICTORY") : battle.result === "defeat" ? red("DEFEAT") : purple("DRAW");
  const verdict = overview.verdict === "advantage" ? green("ADVANTAGE") : overview.verdict === "disadvantage" ? red("DISADVANTAGE") : purple("EVEN");
  const source = battle.source === "supercell" ? "Supercell" : "BrawlTools fallback";
  await pause("match", `${map.name} game review`, [
    `${result}  ${dim(`• ${duration(battle.duration)} • ${source} • ${new Date(battle.battleTime).toLocaleString()}`)}`, "",
    `${bold("Composition")}  ${overview.allyScore}–${overview.enemyScore} ${verdict}  ${dim(`• ${overview.confidence}% confidence`)}`,
    dim(review.summary), "",
    ...table(["Your picks", "Map win", "", "Opposing picks", "Map win"], [18, 9, 4, 18, 9], allies.map((ally, index) => [
      bold(ally.brawlerName), pct(review.winRates.allies[index]), dim("vs"), bold(enemies[index].brawlerName), pct(review.winRates.enemies[index])
    ]))
  ]);
}

async function game(team: PlayerProfile[]) {
  const action = await chooseMap(team);
  if (action === ":maxed") { await configureSeasonMaxed(team); return "again" as const; }
  if (action === ":refresh") {
    try {
      await waitFor("team", "Refreshing player ranks", (async () => {
        await syncProfile(team[0].tag);
        if (team.length > 1) await syncTeamProfiles(team.slice(1).map(player => player.tag)); else replaceTeamProfiles([]);
      })());
      const refreshed = [getProfile(), ...getTeamProfiles()].filter(Boolean) as PlayerProfile[];
      team.splice(0, team.length, ...refreshed);
      const rank = highestRankTier(team.map(player => player.currentRank));
      await pause("team", "Players refreshed", [
        ...team.map(player => `${green("✓")} ${bold(player.name)}  ${purple(player.tag)}  ${player.rankedRankName ?? player.currentRank?.toUpperCase() ?? dim("rank unavailable")}`),
        "", `${orange("◆")} Team rules: ${bold(rank.toUpperCase())} • ${rankFormat(rank).replaceAll("-", " ").toUpperCase()} • POWER ${requiredPower(rank)}`
      ]);
    } catch (error) {
      await pause("team", "Could not refresh players", [red(error instanceof Error ? error.message : String(error)), "The previously saved team is still available."]);
    }
    return "again" as const;
  }
  if (typeof action === "string") return action;
  const effectiveTeam = seasonTeam(team);
  const tables = prepareMatchTables(action, effectiveTeam);
  while (true) {
    if (tables.format !== "all-pick" && await banPhase(action, tables) === "map") return "again" as const;
    if (await pickPhase(action, effectiveTeam, tables) === "done") break;
  }
  if (await postGameChoice(action) === "review") await reviewLatestGame(action, effectiveTeam, tables.rank);
  return "again" as const;
}

async function main() {
  if (process.argv.includes("--version") || process.argv.includes("-v")) {
    console.log(version); return;
  }
  if (process.argv[2] === "init") {
    initializeConfig(); return;
  }
  if (process.argv.includes("--help") || process.argv.includes("-h")) {
    console.log(`DraftLab terminal assistant ${version}\n\n  draftlab\n  draftlab init [--force]\n  draftlab --doctor\n  draftlab --version\n  draftlab install\n\nInside the map prompt: :team, :data, :refresh, :maxed, or :quit`); return;
  }
  if (process.argv.includes("--doctor")) {
    const snapshot = getActiveSnapshot();
    const stats = getMetaStats(); const status = collectorStatus(); const catalog = getBrawlerCatalog();
    const names = (ids: number[]) => ids.map(id => catalog.find(brawler => brawler.id === id)?.name ?? id).join(", ") || "none";
    const automatic = getAutomaticSeasonMaxedBrawlers(); const automaticSource = getAutomaticSeasonMaxedSource();
    console.log([
      bold("DraftLab doctor"), "",
      `${green("✓")} Node ${process.version}`,
      `${green("✓")} Runtime ${process.cwd()}`,
      `${green("✓")} Database ${path.join(process.env.DRAFTLAB_DATA_DIR ?? "data", "draftlab.sqlite")}`,
      `${green("✓")} ${getMaps().filter(map => map.ranked).length} Ranked maps`,
      `${green("✓")} ${stats.length} source-separated evidence rows`,
      `${green("✓")} ${(snapshot?.sources ?? ["local snapshot"]).join(" + ")}`,
      `${stats.some(row => row.source === "brawltools-low") ? green("✓") : dim("○")} BrawlTools low bracket ${stats.filter(row => row.source === "brawltools-low").length} rows`,
      `${stats.some(row => row.source === "brawltools-high") ? green("✓") : dim("○")} BrawlTools high bracket ${stats.filter(row => row.source === "brawltools-high").length} rows`,
      `${stats.some(row => row.source === "official-collector") ? green("✓") : dim("○")} Official evidence ${stats.filter(row => row.source === "official-collector").length} rows • ${stats.filter(row => row.rank).length} rank-aware`,
      `${green("✓")} Unknown use rates stay unknown (${stats.filter(row => row.useRate == null).length} rows)`,
      `${status.observedBattles ? green("✓") : dim("○")} Collector ${status.observedBattles} Ranked battles • ${status.polledPlayers}/${status.queuedPlayers} players polled`,
      `${automatic.length === 3 ? green("✓") : dim("○")} Automatic season rotation: ${names(automatic)}${automaticSource ? ` • ${automaticSource.syncedAt.slice(0, 10)}` : ""}`,
      `${green("✓")} Manual season overrides: ${names(getSeasonMaxedBrawlers())}`,
      `${process.env.SUPERCELL_API_TOKEN ? green("✓") : dim("○")} Official API token ${process.env.SUPERCELL_API_TOKEN ? "configured" : "optional / not configured"}`
    ].join("\n")); return;
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error("DraftLab needs an interactive terminal.");
  readline.emitKeypressEvents(process.stdin, { escapeCodeTimeout: 25 } as unknown as readline.Interface); process.stdin.setRawMode(true); process.stdin.resume(); terminalActive = true; process.stdout.write(`${esc}?1049h${esc}?25l`);
  try {
    let stage: "data" | "team" | "match" = "data"; let team: PlayerProfile[] = [];
    while (true) {
      if (stage === "data") { await loadData(); stage = "team"; }
      if (stage === "team") { team = await setupTeam(); stage = "match"; }
      const next = await game(team);
      if (next === ":quit") break;
      if (next === ":data") stage = "data";
      if (next === ":team") stage = "team";
    }
  } finally { cleanup(); }
}

main().catch(error => { cleanup(); console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
