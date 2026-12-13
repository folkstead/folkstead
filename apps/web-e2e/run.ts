import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { e2ePorts } from "./e2e-ports.ts";
import { journeysToSkip, parseChangedFeatures } from "./journey-scope.ts";

const directory = mkdtempSync(join(tmpdir(), "folkstead-e2e-"));
const playwright = fileURLToPath(import.meta.resolve("@playwright/test/cli"));

function runPlaywright(args: string[], env: NodeJS.ProcessEnv) {
  const child = spawn(process.execPath, [playwright, ...args], { stdio: "inherit", env });
  return new Promise<number>((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code) => resolve(code ?? 1));
  });
}

// CI passes --changed-features on pull requests whose changes stay inside scoped feature libraries (see
// journey-scope.ts). The Playwright config skips the journeys those features cannot reach. Nx hashes the argument, so
// a scoped run is cached apart from a full one.
const scopeFlag = "--changed-features=";
const scopeArgs = process.argv.slice(2).filter((arg) => arg.startsWith(scopeFlag));
const playwrightArgs = process.argv.slice(2).filter((arg) => !arg.startsWith(scopeFlag));
const changedFeatures = scopeArgs.length === 0 ? [] : parseChangedFeatures(scopeArgs.map((arg) => arg.slice(scopeFlag.length)).join(","));
const skipped = journeysToSkip(changedFeatures);
if (changedFeatures.length > 0) {
  console.log(`Journeys scoped to changes in ${changedFeatures.join(", ")}; skipping ${skipped.length} journey files: ${skipped.join(", ") || "none"}`);
}

try {
  // CI installs the browser here rather than in a workflow step, so runs that
  // restore this task from the Nx cache skip the download entirely.
  const installed = process.env.CI
    ? await runPlaywright(["install", "--only-shell", "chromium"], process.env)
    : 0;
  // Each CI shard has its own runner, so it keeps the fixed default ports. Local runs pick free
  // ports unless they are set, so concurrent runs on one machine do not collide.
  const ports = process.env.CI ? undefined : await e2ePorts(process.env);
  if (ports) console.log(`Browser suite ports: web ${ports.FOLKSTEAD_E2E_WEB_PORT}, API ${ports.FOLKSTEAD_E2E_API_PORT}`);
  process.exitCode = installed !== 0 ? installed : await runPlaywright(
    ["test", "--config", "apps/web-e2e/playwright.config.ts", ...playwrightArgs],
    { ...process.env, ...ports, FOLKSTEAD_E2E_DATA_DIR: directory, FOLKSTEAD_E2E_SKIP: skipped.join(",") },
  );
} finally {
  rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
