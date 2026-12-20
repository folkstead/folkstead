// Starts an extracted production release twice against one data directory, as
// systemd does on the VM, and checks serving, origin enforcement, and persistence.
// Then starts it as the hosted demo against a fresh directory.
// Usage: node deploy/gce/release-smoke.ts <extracted-release-directory>
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const port = 3082;
const base = `http://127.0.0.1:${port}`;
const origin = "https://folkstead.app";
const demoOrigin = "https://dev.folkstead.app";
const account = { email: "release-check@example.test", password: "test-release-password", name: "Release check", ageConfirmed: true };

async function start(release: string, dataDirectory: string, secret: string, mode: Record<string, string> = {}) {
  const app = spawn(process.execPath, ["dist/api/apps/api/src/main.js"], {
    cwd: release,
    stdio: ["ignore", "inherit", "inherit"],
    env: {
      PATH: process.env.PATH ?? "/usr/bin:/bin",
      NODE_ENV: "production",
      FOLKSTEAD_API_HOST: "127.0.0.1",
      FOLKSTEAD_API_PORT: String(port),
      FOLKSTEAD_DATA_DIR: dataDirectory,
      FOLKSTEAD_ORIGIN: origin,
      BETTER_AUTH_SECRET: secret,
      // Startup must not contact the relay; no test step sends mail.
      FOLKSTEAD_SMTP_URL: "smtps://smtp.invalid:465",
      FOLKSTEAD_SMTP_FROM: "noreply@folkstead.app",
      ...mode,
    },
  });
  const exited = once(app, "exit");
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (app.exitCode !== null || app.signalCode !== null) throw new Error("The release exited during startup");
    try {
      const response = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(2_000) });
      assert.deepEqual(await response.json(), { status: "ok" });
      return {
        async stop() {
          app.kill("SIGTERM");
          await exited;
          assert.equal(app.exitCode, 0, "The release must stop cleanly on SIGTERM");
        },
      };
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  app.kill("SIGKILL");
  throw new Error("The release did not become healthy within 60 seconds");
}

function post(path: string, body?: unknown, requestOrigin = origin) {
  return fetch(`${base}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: requestOrigin },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function errorCode(response: Response) {
  const body: unknown = await response.json();
  if (typeof body !== "object" || body === null) return undefined;
  const code: unknown = Reflect.get(body, "code");
  return code;
}

async function checkInstallName(name: string) {
  const manifest = await fetch(`${base}/manifest.webmanifest`);
  assert.equal(manifest.status, 200);
  assert.match(manifest.headers.get("content-type") ?? "", /^application\/manifest\+json\b/);
  assert.partialDeepStrictEqual(await manifest.json(), { id: "/", name, short_name: name });
}

const releaseArgument = process.argv[2];
if (!releaseArgument) throw new Error("Pass the extracted release directory");
const release = resolve(releaseArgument);
const indexHtml = readFileSync(join(release, "dist/web/index.html"), "utf8");
const releaseEntries = readdirSync(release).sort();
const scratch = mkdtempSync(join(tmpdir(), "folkstead-release-"));
const dataDirectory = join(scratch, "data");
const demoDirectory = join(scratch, "demo");
const secret = randomBytes(32).toString("hex");

try {
  const first = await start(release, dataDirectory, secret);
  try {
    assert.equal(await (await fetch(`${base}/`)).text(), indexHtml, "GET / must serve the release HTML");
    await checkInstallName("Folkstead");
    const deepLink = await fetch(`${base}/c/release-check/meetups`);
    assert.equal(deepLink.status, 200);
    assert.equal(await deepLink.text(), indexHtml, "Client routes must fall back to the release HTML");
    const script = /src="(\/assets\/[^"]+\.js)"/.exec(indexHtml)?.[1];
    assert.ok(script, "The release HTML must reference a bundled script");
    const asset = await fetch(`${base}${script}`);
    assert.equal(asset.status, 200);
    assert.match(asset.headers.get("content-type") ?? "", /javascript/);
    const missingApi = await fetch(`${base}/api/not-a-route`);
    assert.equal(missingApi.status, 404, "Unknown API paths must not fall back to the HTML");
    for (const path of ["/api/dev/demo", "/api/dev/inbox"]) {
      assert.equal((await fetch(`${base}${path}`)).status, 404, `Ordinary production must not serve ${path}`);
    }

    const foreign = await post("/api/auth/sign-in/email", account, "https://attacker.example");
    assert.equal(foreign.status, 403);
    assert.equal(await errorCode(foreign), "INVALID_ORIGIN");
    const signUp = await post("/api/auth/sign-up/email", account);
    assert.equal(signUp.status, 200, "Sign-up must succeed with the configured origin");
  } finally {
    await first.stop();
  }

  const second = await start(release, dataDirectory, secret);
  try {
    // The account persists across restarts; it remains unverified because no mail was sent.
    const signIn = await post("/api/auth/sign-in/email", { email: account.email, password: account.password });
    assert.equal(signIn.status, 403);
    assert.equal(await errorCode(signIn), "EMAIL_NOT_VERIFIED");
  } finally {
    await second.stop();
  }

  assert.ok(readdirSync(dataDirectory).includes("folkstead.sqlite"), "The database must live in FOLKSTEAD_DATA_DIR");
  assert.throws(() => readFileSync(join(dataDirectory, ".demo-owner")), "Ordinary data must not be marked as demo data");

  const demo = await start(release, demoDirectory, secret, {
    FOLKSTEAD_ORIGIN: demoOrigin,
    FOLKSTEAD_DEMO: "1",
    FOLKSTEAD_SMTP_URL: "",
    FOLKSTEAD_SMTP_FROM: "",
  });
  try {
    await checkInstallName("Folkstead Dev");
    assert.equal((await fetch(`${base}/api/dev/demo`)).status, 200);
    assert.equal((await post("/api/dev/demo/reset", undefined, demoOrigin)).status, 200);
    const entered = await post("/api/dev/demo/enter/dylan-h", undefined, demoOrigin);
    assert.equal(entered.status, 200);
    assert.ok(entered.headers.getSetCookie().some((cookie) => /^__Secure-folkstead-demo-[0-9a-f]{16}\.session_token=.*; Secure/i.test(cookie)),
      "Demo sessions must use Secure, demo-scoped cookies");
    assert.equal((await post("/api/dev/demo/reset", undefined, origin)).status, 403);
    assert.equal((await fetch(`${base}/api/dev/inbox`)).status, 200);
    assert.equal(await (await fetch(`${base}/dev/demo`)).text(), indexHtml);
  } finally {
    await demo.stop();
  }
  assert.ok(readdirSync(demoDirectory).includes(".demo-owner"), "The hosted demo must mark its data directory");
  assert.deepEqual(readdirSync(release).sort(), releaseEntries, "The release directory must stay read-only");
  console.log("Release restart smoke test passed");
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
