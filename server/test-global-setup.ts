import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export default function setup() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "draftlab-tests-"));
  process.env.DRAFTLAB_DATA_DIR = dataDir;
  process.env.COLLECTOR_ENABLED = "false";
  process.env.NODE_ENV = "test";

  return () => fs.rmSync(dataDir, { recursive: true, force: true });
}
