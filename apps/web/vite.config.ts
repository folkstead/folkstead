import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import tailwind from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import type { Plugin } from "vitest/config";
import { z } from "zod";
import { releaseHistory } from "../../tools/app-version-history.ts";

const root = fileURLToPath(new URL(".", import.meta.url));
const rootPackage = z.object({ version: z.string() }).parse(JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")));
const appVersion = process.env.FOLKSTEAD_APP_VERSION || `${rootPackage.version}-dev`;
const repositoryRoot = fileURLToPath(new URL("../..", import.meta.url));
// Set by CI for a pull request build, whose newest release is GitHub's test merge.
const pullRequest = z.coerce.number().int().positive().optional().parse(process.env.FOLKSTEAD_PR_NUMBER || undefined);
const backendPort = process.env.FOLKSTEAD_API_PORT ?? "3001";

const changelogId = "virtual:folkstead-changelog";

/** Serves the release history, read from git when the app is built or served, as `virtual:folkstead-changelog`. */
function changelog(): Plugin {
  return {
    name: "folkstead-changelog",
    resolveId: (source) => source === changelogId ? "\0" + changelogId : undefined,
    load(id) {
      if (id !== "\0" + changelogId) return undefined;
      const releases = releaseHistory(undefined, { cwd: repositoryRoot, ...(pullRequest === undefined ? {} : { prNumber: pullRequest }) });
      return "export default " + JSON.stringify(releases) + ";";
    },
  };
}

export default defineConfig({
  root,
  define: {
    "import.meta.env.VITE_FOLKSTEAD_DEMO": JSON.stringify(process.env.FOLKSTEAD_DEMO === "1"),
    "import.meta.env.VITE_FOLKSTEAD_APP_VERSION": JSON.stringify(appVersion),
  },
  plugins: [react(), tailwind(), changelog()],
  build: { outDir: "../../dist/web", emptyOutDir: true },
  server: {
    host: "127.0.0.1",
    port: Number(process.env.FOLKSTEAD_WEB_PORT ?? "5173"),
    strictPort: true,
    proxy: { "/api": "http://127.0.0.1:" + backendPort },
  },
  test: { include: ["src/**/*.spec.ts?(x)"], environment: "jsdom" },
});
