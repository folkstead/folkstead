import { resolve } from "node:path";
import web from "../web/vite.config.js";

const dataDirectory = process.env.FOLKSTEAD_E2E_DATA_DIR;
if (!dataDirectory) throw new Error("Run the Playwright suite with pnpm e2e.");

export default { ...web, cacheDir: resolve(dataDirectory, "vite-cache") };
