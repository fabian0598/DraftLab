import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const stagingRoot = path.join(root, ".release-staging");
const staging = path.join(stagingRoot, "draftlab-cli");
const release = path.join(root, "release");
const rootPackage = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const lock = JSON.parse(fs.readFileSync(path.join(root, "package-lock.json"), "utf8"));
const sqliteVersion = lock.packages?.["node_modules/better-sqlite3"]?.version;

if (!sqliteVersion) throw new Error("Could not resolve better-sqlite3 from package-lock.json.");
fs.rmSync(stagingRoot, { recursive: true, force: true });
fs.mkdirSync(staging, { recursive: true });
fs.mkdirSync(release, { recursive: true });
fs.cpSync(path.join(root, "dist", "cli", "server"), path.join(staging, "server"), { recursive: true });
fs.cpSync(path.join(root, "dist", "cli", "shared"), path.join(staging, "shared"), { recursive: true });
fs.mkdirSync(path.join(staging, "bin"), { recursive: true });
fs.copyFileSync(path.join(root, "bin", "install-packaged.mjs"), path.join(staging, "bin", "install.mjs"));
fs.copyFileSync(path.join(root, ".env.example"), path.join(staging, "config.example"));
for (const file of ["LICENSE", "THIRD_PARTY_NOTICES.md"]) fs.copyFileSync(path.join(root, file), path.join(staging, file));
fs.copyFileSync(path.join(root, "docs", "CLI.md"), path.join(staging, "README.md"));

const launcher = `#!/usr/bin/env node
import { fileURLToPath } from "node:url";
import os from "node:os";
import path from "node:path";
const root = fileURLToPath(new URL("..", import.meta.url));
process.chdir(root);
process.env.DRAFTLAB_VERSION ||= ${JSON.stringify(rootPackage.version)};
process.env.DRAFTLAB_DATA_DIR ||= path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share"), "draftlab");
process.env.DRAFTLAB_ENV_FILE ||= path.join(process.env.DRAFTLAB_DATA_DIR, ".env");
if (process.argv[2] === "install") await import("./install.mjs");
else await import("../server/cli.js");
`;
fs.writeFileSync(path.join(staging, "bin", "draftlab.mjs"), launcher, { mode: 0o755 });
fs.writeFileSync(path.join(staging, "package.json"), `${JSON.stringify({
  name: "draftlab-cli",
  version: rootPackage.version,
  description: rootPackage.description,
  type: "module",
  license: rootPackage.license,
  engines: rootPackage.engines,
  bin: { draftlab: "./bin/draftlab.mjs" },
  files: ["bin", "server", "shared", "config.example", "README.md", "LICENSE", "THIRD_PARTY_NOTICES.md"],
  dependencies: { "better-sqlite3": sqliteVersion }
}, null, 2)}\n`);

const packed = spawnSync("npm", ["pack", "--ignore-scripts", "--json", "--pack-destination", release], {
  cwd: staging,
  encoding: "utf8",
  env: { ...process.env, npm_config_cache: path.join(stagingRoot, "npm-cache") },
  stdio: ["ignore", "pipe", "inherit"]
});
if (packed.status !== 0) throw new Error("npm pack failed.");
const result = JSON.parse(packed.stdout)[0];
const archive = path.join(release, result.filename);
const digest = createHash("sha256").update(fs.readFileSync(archive)).digest("hex");
fs.writeFileSync(`${archive}.sha256`, `${digest}  ${result.filename}\n`);
fs.rmSync(stagingRoot, { recursive: true, force: true });
console.log(`Created ${path.relative(root, archive)}\nSHA-256 ${digest}`);
