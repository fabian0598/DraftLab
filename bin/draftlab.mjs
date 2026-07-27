#!/usr/bin/env node
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
process.chdir(root);
process.env.DRAFTLAB_VERSION ||= JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;

if (process.argv[2] === "install") {
  await import("./install.mjs");
} else {
  try {
    const { tsImport } = await import("tsx/esm/api");
    await tsImport(new URL("../server/cli.ts", import.meta.url).href, import.meta.url);
  } catch (error) {
    if (error?.code === "ERR_MODULE_NOT_FOUND") console.error(`DraftLab dependencies are missing. Run:\n\n  cd ${root}\n  npm install\n  npm run install:cli`);
    else throw error;
    process.exitCode = 1;
  }
}
