import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const manifest = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const archive = `draftlab-cli-${manifest.version}.tgz`;
if (!fs.existsSync(path.join(root, "release", archive))) throw new Error(`No ${archive} found. Run npm run package:cli first.`);

const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "draftlab-cli-smoke-"));
const command = process.platform === "win32" ? "npm.cmd" : "npm";
const binary = path.join(temporary, "node_modules", ".bin", process.platform === "win32" ? "draftlab.cmd" : "draftlab");
const dataDir = path.join(temporary, "data");
const config = path.join(temporary, "config", ".env");
const environment = {
  ...process.env,
  DRAFTLAB_DATA_DIR: dataDir,
  DRAFTLAB_ENV_FILE: config,
  npm_config_cache: path.join(temporary, "npm-cache")
};
const run = (executable, args, options = {}) => {
  const result = spawnSync(executable, args, { cwd: temporary, encoding: "utf8", env: environment, ...options });
  if (result.status !== 0) throw new Error(result.stderr || result.stdout || `${executable} failed.`);
  return result.stdout.trim();
};

try {
  run(command, ["install", "--no-audit", "--no-fund", path.join(root, "release", archive)]);
  const actualVersion = run(binary, ["--version"]);
  if (actualVersion !== manifest.version) throw new Error(`Expected version ${manifest.version}, received ${actualVersion}.`);
  run(binary, ["init"]);
  if (!fs.existsSync(config) || !fs.readFileSync(config, "utf8").includes("COLLECTOR_ENABLED=true")) throw new Error("draftlab init did not create the packaged configuration.");
  run(binary, ["--doctor"]);
  console.log(`CLI package smoke test passed: ${archive} (${actualVersion})`);
} finally {
  fs.rmSync(temporary, { recursive: true, force: true });
}
