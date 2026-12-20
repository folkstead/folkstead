import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import tailwind from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defaultClientConditions } from "vite";
import { defineConfig } from "vitest/config";
import type { Plugin } from "vitest/config";
import { z } from "zod";
import { releaseHistory } from "../../tools/app-version-history.ts";

const root = fileURLToPath(new URL(".", import.meta.url));
const rootPackage = z.object({ version: z.string() }).parse(JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")));
// Unit tests always run as a development build, whatever release CI has stamped, so the update prompt stays out of them.
const stamped = process.env.VITEST ? {} : process.env;
const appVersion = stamped.FOLKSTEAD_APP_VERSION || `${rootPackage.version}-dev`;
const repositoryRoot = fileURLToPath(new URL("../..", import.meta.url));
// Set by CI for a pull request build, whose newest release is GitHub's test merge.
const pullRequest = z.coerce.number().int().positive().optional().parse(stamped.FOLKSTEAD_PR_NUMBER || undefined);
const backendPort = process.env.FOLKSTEAD_API_PORT ?? "3001";

const changelogId = "virtual:folkstead-changelog";

function legalNotices(): Plugin {
  return {
    name: "folkstead-legal-notices",
    generateBundle() {
      for (const fileName of ["LICENSE.md", "THIRD-PARTY-NOTICES.md"]) {
        this.emitFile({ type: "asset", fileName, source: readFileSync(new URL(`../../${fileName}`, import.meta.url)) });
      }
    },
  };
}

/**
 * Reads the release history from git. It reaches the app two ways: as `virtual:folkstead-changelog`, the history the
 * app was built from, and as `/changelog.json`, which a running app polls to learn about newer releases.
 */
function changelog(): Plugin {
  const read = () => JSON.stringify(releaseHistory(undefined, { cwd: repositoryRoot, ...(pullRequest === undefined ? {} : { prNumber: pullRequest }) }));
  const currentHead = () => execFileSync("git", ["rev-parse", "HEAD"], { cwd: repositoryRoot, encoding: "utf8" }).trim();
  // Reading the history takes seconds and blocks the server, so the bundle and `/changelog.json` share one
  // reading per commit.
  let history: { head: string; body: string } | undefined;
  const current = () => {
    const head = currentHead();
    if (history?.head !== head) history = { head, body: read() };
    return history.body;
  };
  return {
    name: "folkstead-changelog",
    resolveId: (source) => source === changelogId ? "\0" + changelogId : undefined,
    load(id) {
      if (id !== "\0" + changelogId) return undefined;
      return "export default " + current() + ";";
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "changelog.json", source: current() + "\n" });
    },
    configureServer(server) {
      // Read it while the server starts, rather than during the first page's requests.
      current();
      server.middlewares.use("/changelog.json", (request, response, next) => {
        if (request.method !== "GET") {
          next();
          return;
        }
        try {
          const body = current();
          response.setHeader("content-type", "application/json");
          response.setHeader("cache-control", "no-store");
          response.end(body);
        } catch (error) {
          next(error);
        }
      });
    },
  };
}

/**
 * The native shell lays the WebView out inside the system bars itself (Capacitor `SystemBars` with native insets handling),
 * so the page must not also pad for them: `cover` would add the safe-area insets a second time.
 */
function nativeViewport(): Plugin {
  return { name: "folkstead-native-viewport", transformIndexHtml: (html) => html.replace("viewport-fit=cover", "viewport-fit=contain") };
}

const workerFile = "notification-worker.js";

function notificationWorker(): Plugin {
  return {
    name: "folkstead-notification-worker",
    configureServer(server) {
      server.middlewares.use((request, _response, next) => {
        if (request.url === "/" + workerFile) request.url = "/src/notifications/notification-worker.ts";
        next();
      });
    },
  };
}

function demoInstallManifest(): Plugin {
  return {
    name: "folkstead-demo-install-manifest",
    configureServer(server) {
      server.middlewares.use((request, _response, next) => {
        if (request.url) {
          request.url = request.url.replace(/^\/manifest\.webmanifest(?=\?|$)/, "/manifest-dev.webmanifest");
        }
        next();
      });
    },
  };
}

export default defineConfig(({ mode }) => ({
  root,
  // The `paths` in tsconfig.json map the @folkstead aliases for the dev server, builds, and tests alike.
  // Workspace libraries resolve to their TypeScript source through the `folkstead-source` condition in package.json `imports`.
  resolve: { tsconfigPaths: true, conditions: ["folkstead-source", ...defaultClientConditions] },
  define: {
    "import.meta.env.VITE_FOLKSTEAD_DEMO": JSON.stringify(process.env.FOLKSTEAD_DEMO === "1"),
    "import.meta.env.VITE_FOLKSTEAD_APP_VERSION": JSON.stringify(appVersion),
    // Only the debug app calls a backend other than the public one. The name has no VITE_ prefix, so Vite never reads it from
    // the environment or a .env file: a release build cannot be repointed, and only this define can set it.
    ...(mode === "native-debug" ? { "import.meta.env.FOLKSTEAD_NATIVE_BACKEND": JSON.stringify(process.env.FOLKSTEAD_NATIVE_BACKEND ?? "http://localhost:3001") } : {}),
  },
  plugins: [
    react(), tailwind(), changelog(), legalNotices(), notificationWorker(),
    ...(process.env.FOLKSTEAD_DEMO === "1" ? [demoInstallManifest()] : []),
    ...(mode === "native" || mode === "native-debug" ? [nativeViewport()] : []),
  ],
  build: {
    outDir: mode === "native" || mode === "native-debug" ? `../../dist/${mode}` : "../../dist/web", emptyOutDir: true,
    rolldownOptions: {
      input: { index: root + "index.html", notifications: root + "src/notifications/notification-worker.ts" },
      output: { entryFileNames: (entry) => entry.name === "notifications" ? workerFile : "assets/[name]-[hash].js" },
    },
  },
  server: {
    host: "127.0.0.1",
    port: Number(process.env.FOLKSTEAD_WEB_PORT ?? "5173"),
    strictPort: true,
    proxy: { "/api": "http://127.0.0.1:" + backendPort },
  },
  test: { include: ["src/**/*.spec.ts?(x)"], environment: "jsdom", setupFiles: ["src/test-setup.ts"] },
}));
