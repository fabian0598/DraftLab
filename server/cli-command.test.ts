import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

const root = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "draftlab-cli-commands-"));
const config = path.join(temporary, "config", ".env");
const environment = {
  ...process.env,
  DRAFTLAB_DATA_DIR: path.join(temporary, "data"),
  DRAFTLAB_ENV_FILE: config,
  NODE_ENV: "test"
};
const run = (...args: string[]) => spawnSync(process.execPath, [path.join(root, "bin", "draftlab.mjs"), ...args], {
  cwd: root,
  env: environment,
  encoding: "utf8"
});

afterAll(() => fs.rmSync(temporary, { recursive: true, force: true }));

describe("CLI commands", () => {
  it("prints the package version", () => {
    const result = run("--version");
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe("0.1.0");
  });

  it("creates configuration without overwriting it by default", () => {
    const first = run("init");
    expect(first.status).toBe(0);
    expect(fs.readFileSync(config, "utf8")).toContain("COLLECTOR_ENABLED=true");
    fs.appendFileSync(config, "\nKEEP_ME=true\n");
    const second = run("init");
    expect(second.status).toBe(0);
    expect(second.stdout).toContain("already exists");
    expect(fs.readFileSync(config, "utf8")).toContain("KEEP_ME=true");
  });
});
