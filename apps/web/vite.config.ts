import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import tailwind from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import { z } from "zod";

const root = fileURLToPath(new URL(".", import.meta.url));
const rootPackage = z.object({ version: z.string() }).parse(JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")));
const appVersion = process.env.FOLKSTEAD_APP_VERSION || `${rootPackage.version}-dev`;
const backendPort = process.env.FOLKSTEAD_API_PORT ?? "3001";

export default defineConfig({
  root,
  define: {
    "import.meta.env.VITE_FOLKSTEAD_DEMO": JSON.stringify(process.env.FOLKSTEAD_DEMO === "1"),
    "import.meta.env.VITE_FOLKSTEAD_APP_VERSION": JSON.stringify(appVersion),
  },
  plugins: [react(), tailwind()],
  build: { outDir: "../../dist/web", emptyOutDir: true },
  server: {
    host: "127.0.0.1",
    port: Number(process.env.FOLKSTEAD_WEB_PORT ?? "5173"),
    strictPort: true,
    proxy: { "/api": "http://127.0.0.1:" + backendPort },
  },
  test: { include: ["src/**/*.spec.ts?(x)"], environment: "jsdom" },
});
