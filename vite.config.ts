import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: 5173,
    proxy: { "/api": "http://127.0.0.1:3100" }
  },
  build: {
    outDir: "dist/web",
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("recharts") || id.includes("d3-")) return "charts";
          if (id.includes("node_modules/react") || id.includes("node_modules/lucide-react")) return "ui-vendor";
        }
      }
    }
  }
});
