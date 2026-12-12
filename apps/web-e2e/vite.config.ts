import { resolve } from "node:path";
import { defineConfig } from "vitest/config";
import web from "../web/vite.config.js";

const dataDirectory = process.env.FOLKSTEAD_E2E_DATA_DIR;
if (!dataDirectory) throw new Error("Run the Playwright suite with pnpm e2e.");

// The web config is exported in function form, so resolve it with the same environment Vite passes to this config.
export default defineConfig((env) => ({ ...web(env), cacheDir: resolve(dataDirectory, "vite-cache") }));
