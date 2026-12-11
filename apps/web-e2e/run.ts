import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const directory = mkdtempSync(join(tmpdir(), "folkstead-e2e-"));
const playwright = fileURLToPath(import.meta.resolve("@playwright/test/cli"));

function runPlaywright(args: string[], env: NodeJS.ProcessEnv) {
  const child = spawn(process.execPath, [playwright, ...args], { stdio: "inherit", env });
  return new Promise<number>((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code) => resolve(code ?? 1));
  });
}

try {
  // CI installs the browser here rather than in a workflow step, so runs that
  // restore this task from the Nx Cloud cache skip the download entirely.
  const installed = process.env.CI
    ? await runPlaywright(["install", "--only-shell", "chromium"], process.env)
    : 0;
  process.exitCode = installed !== 0 ? installed : await runPlaywright(
    ["test", "--config", "apps/web-e2e/playwright.config.ts", ...process.argv.slice(2)],
    { ...process.env, FOLKSTEAD_E2E_DATA_DIR: directory },
  );
} finally {
  rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
