#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const launcher = path.join(root, "bin", "draftlab.mjs");
const directory = process.env.DRAFTLAB_BIN_DIR || path.join(os.homedir(), ".local", "bin");
const target = path.join(directory, process.platform === "win32" ? "draftlab.cmd" : "draftlab");

if (Number(process.versions.node.split(".")[0]) < 22) throw new Error(`DraftLab requires Node.js 22 or newer (found ${process.version}).`);
if (!fs.existsSync(path.join(root, "node_modules", "tsx"))) throw new Error(`DraftLab dependencies are missing. Run "npm install" in ${root}, then retry.`);

fs.mkdirSync(directory, { recursive: true });
if (process.platform === "win32") {
  const contents = `@echo off\r\nnode "${launcher}" %*\r\n`;
  if (fs.existsSync(target) && fs.readFileSync(target, "utf8") !== contents) throw new Error(`Refusing to replace another command: ${target}`);
  fs.writeFileSync(target, contents);
} else {
  if (fs.existsSync(target) || fs.lstatSync(target, { throwIfNoEntry: false })?.isSymbolicLink()) {
    const stat = fs.lstatSync(target);
    if (!stat.isSymbolicLink()) throw new Error(`Refusing to replace existing file: ${target}`);
    let existing;
    try { existing = fs.realpathSync(target); } catch { throw new Error(`Refusing to replace unrelated broken link: ${target}`); }
    if (existing !== fs.realpathSync(launcher)) throw new Error(`Refusing to replace another command: ${target}`);
    if (path.resolve(directory, fs.readlinkSync(target)) !== launcher) fs.unlinkSync(target);
  }
  if (!fs.existsSync(target)) fs.symlinkSync(launcher, target);
}

const check = spawnSync(target, ["--help"], { encoding: "utf8" });
if (check.status !== 0) throw new Error(check.stderr || "Installed launcher did not start.");
console.log(`DraftLab installed: ${target}`);
if (!(process.env.PATH ?? "").split(path.delimiter).includes(directory)) {
  const shell = path.basename(process.env.SHELL ?? "");
  const profile = !process.env.DRAFTLAB_BIN_DIR && shell === "zsh" ? path.join(os.homedir(), ".zprofile")
    : !process.env.DRAFTLAB_BIN_DIR && shell === "bash" ? path.join(os.homedir(), ".bash_profile") : null;
  const line = 'export PATH="$HOME/.local/bin:$PATH" # DraftLab CLI';
  if (profile && !process.argv.includes("--no-profile")) {
    const existing = fs.existsSync(profile) ? fs.readFileSync(profile, "utf8") : "";
    if (!existing.includes("# DraftLab CLI")) fs.appendFileSync(profile, `${existing.endsWith("\n") || !existing ? "" : "\n"}${line}\n`);
    console.log(`Terminal PATH configured in ${profile}. Open a new terminal, then run \`draftlab\`.`);
  } else console.log(`\nAdd this line to your shell profile, then open a new terminal:\n\n  export PATH="${directory}:$PATH"`);
} else console.log("Run `draftlab` from any folder.");
