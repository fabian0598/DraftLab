import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    exclude: ["node_modules/**", "dist/**"],
    globalSetup: ["./server/test-global-setup.ts"],
    fileParallelism: false,
    coverage: { reporter: ["text"] }
  }
});
