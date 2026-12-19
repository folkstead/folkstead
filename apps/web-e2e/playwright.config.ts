import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";
import { z } from "zod";

const root = fileURLToPath(new URL("../..", import.meta.url));
const port = z.coerce.number().int().min(1).max(65_535);
const webPort = port.parse(process.env.FOLKSTEAD_E2E_WEB_PORT ?? 5273);
const apiPort = port.parse(process.env.FOLKSTEAD_E2E_API_PORT ?? 3273);
const origin = "http://localhost:" + webPort;
const dataDirectory = process.env.FOLKSTEAD_E2E_DATA_DIR;
if (!dataDirectory) throw new Error("Run the Playwright suite with pnpm e2e.");

const env = {
  NODE_ENV: "development",
  FOLKSTEAD_WEB_PORT: String(webPort),
  FOLKSTEAD_API_PORT: String(apiPort),
  FOLKSTEAD_ORIGIN: origin,
  FOLKSTEAD_DATA_DIR: dataDirectory,
  FOLKSTEAD_WEB_PUSH: "1",
  // The accounts that may review reports about a community's only owner, and set each community's plan and features.
  FOLKSTEAD_STAFF_EMAILS: "chat-reports-staff@example.test,page-bars-staff@example.test,feature-availability-staff-narrow@example.test,feature-availability-staff-wide@example.test",
};

// Journey files a scoped pull request run skips; run.ts sets this from --changed-features (see journey-scope.ts).
const skipped = (process.env.FOLKSTEAD_E2E_SKIP ?? "").split(",").filter((file) => file !== "");

export default defineConfig({
  testDir: "./src",
  testIgnore: skipped.map((file) => "**/" + file),
  outputDir: "../../test-results",
  fullyParallel: false,
  workers: process.env.CI ? 4 : 1,
  forbidOnly: Boolean(process.env.CI),
  timeout: 45_000,
  // One line per test with its duration, in CI too, so slow tests and timeout budgets can be read from the log.
  reporter: "list",
  use: {
    ...devices["Desktop Chrome"],
    baseURL: origin,
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command: "tsx --tsconfig apps/api/tsconfig.json apps/api/src/main.ts",
      cwd: root,
      env,
      url: "http://127.0.0.1:" + apiPort + "/api/health",
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      command: "vite --config apps/web-e2e/vite.config.ts",
      cwd: root,
      // A release version, so the update prompt is active; the tests supply the releases it compares with.
      env: { ...env, FOLKSTEAD_APP_VERSION: "1.0.0" },
      url: origin + "/sign-in",
      reuseExistingServer: false,
      timeout: 30_000,
    },
  ],
});
