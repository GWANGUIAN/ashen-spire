import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

const core = fileURLToPath(new URL("./lib/pixelfx/src/core/index.js", import.meta.url));

export default defineConfig({
  base: process.env.GITHUB_PAGES ? "/ashen-spire/" : "/",
  resolve: { alias: [{ find: /^pixelfx$/, replacement: core }] },
  build: { target: "es2022", chunkSizeWarningLimit: 4000 },
  server: { port: 5173 },
  test: { environment: "node", setupFiles: ["tests/setup.ts"] },
} as any);
