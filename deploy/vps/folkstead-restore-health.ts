// Starts an installed Folkstead release against a restored data directory and
// checks its health endpoint. The backup job runs this inside a private network
// namespace as an unprivileged dynamic user, so the placeholder origin and SMTP
// relay below are never contacted.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { join } from "node:path";

export async function checkRestore(release: string, dataDirectory: string, timeoutMs = 60_000, port = 3082) {
  const app = spawn(process.execPath, [join(release, "dist/api/apps/api/src/main.js")], {
    cwd: release,
    stdio: "ignore",
    env: {
      PATH: process.env.PATH ?? "/usr/bin:/bin",
      NODE_ENV: "production",
      FOLKSTEAD_API_HOST: "127.0.0.1",
      FOLKSTEAD_API_PORT: String(port),
      FOLKSTEAD_DATA_DIR: dataDirectory,
      FOLKSTEAD_ORIGIN: "https://restore-check.invalid",
      BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
      FOLKSTEAD_SMTP_URL: "smtps://smtp.invalid:465",
      FOLKSTEAD_SMTP_FROM: "restore-check@folkstead.invalid",
    },
  });
  const exited = once(app, "exit");
  const running = () => app.exitCode === null && app.signalCode === null;
  const deadline = Date.now() + timeoutMs;
  try {
    while (Date.now() < deadline && running()) {
      try {
        const response = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(2_000) });
        const body: unknown = await response.json();
        if (response.ok && typeof body === "object" && body !== null && Reflect.get(body, "status") === "ok") return true;
      } catch {
        // The app is still starting.
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    return false;
  } finally {
    if (running()) {
      app.kill("SIGTERM");
      const forced = setTimeout(() => app.kill("SIGKILL"), 10_000);
      await exited;
      clearTimeout(forced);
    }
  }
}

if (import.meta.main) {
  const [release, dataDirectory] = process.argv.slice(2);
  if (!release || !dataDirectory) {
    console.error("Usage: folkstead-restore-health.ts <release-directory> <data-directory>");
    process.exitCode = 2;
  } else if (!await checkRestore(release, dataDirectory)) {
    console.error("The restored Folkstead release did not report healthy");
    process.exitCode = 1;
  }
}
