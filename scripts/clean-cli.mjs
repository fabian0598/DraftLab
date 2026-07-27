import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
fs.rmSync(path.join(root, "dist", "cli"), { recursive: true, force: true });
fs.rmSync(path.join(root, "dist", "types", "cli.tsbuildinfo"), { force: true });
