import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const directory = mkdtempSync(join(tmpdir(), "folkstead-e2e-"));
const playwright = fileURLToPath(import.meta.resolve("@playwright/test/cli"));

try {
  const child = spawn(process.execPath, [
    playwright, "test", "--config", "apps/web-e2e/playwright.config.ts", ...process.argv.slice(2),
  ], {
    stdio: "inherit",
    env: { ...process.env, FOLKSTEAD_E2E_DATA_DIR: directory },
  });
  process.exitCode = await new Promise<number>((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code) => resolve(code ?? 1));
  });
} finally {
  rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
