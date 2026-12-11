import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { checkRestore } from "./folkstead-restore-health.ts";

// A stand-in release whose health depends on the data directory it is given.
const fakeMain = `import { writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
const data = process.env.FOLKSTEAD_DATA_DIR;
writeFileSync(join(data, "pid"), String(process.pid));
writeFileSync(join(data, "env.json"), JSON.stringify(process.env));
if (data.endsWith("crashes")) process.exit(1);
createServer((request, response) => {
  response.setHeader("Content-Type", "application/json");
  response.end(JSON.stringify({ status: data.endsWith("healthy") ? "ok" : "starting" }));
}).listen(Number(process.env.FOLKSTEAD_API_PORT), "127.0.0.1");
`;

let scratch: string;
let release: string;

function freePort() {
  return new Promise<number>((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => {
        if (address && typeof address === "object") resolve(address.port);
        else reject(new Error("No port"));
      });
    });
  });
}

function dataDirectory(name: string) {
  const directory = join(scratch, name);
  mkdirSync(directory);
  return directory;
}

function stopped(directory: string) {
  const pid = Number(readFileSync(join(directory, "pid"), "utf8"));
  try {
    process.kill(pid, 0);
    return false;
  } catch {
    return true;
  }
}

beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), "folkstead-restore-test-"));
  release = join(scratch, "release");
  mkdirSync(join(release, "dist/api/apps/api/src"), { recursive: true });
  writeFileSync(join(release, "package.json"), JSON.stringify({ type: "module" }));
  writeFileSync(join(release, "dist/api/apps/api/src/main.js"), fakeMain);
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

it("starts the release in production mode against the restored data and stops it", async () => {
  const data = dataDirectory("healthy");
  vi.stubEnv("BACKUP_WRITER", "writer@fixture.iam.gserviceaccount.com");
  await expect(checkRestore(release, data, 15_000, await freePort())).resolves.toBe(true);
  expect(stopped(data)).toBe(true);
  const env: unknown = JSON.parse(readFileSync(join(data, "env.json"), "utf8"));
  expect(env).toMatchObject({
    NODE_ENV: "production",
    FOLKSTEAD_API_HOST: "127.0.0.1",
    FOLKSTEAD_DATA_DIR: data,
    FOLKSTEAD_ORIGIN: "https://restore-check.invalid",
    FOLKSTEAD_SMTP_URL: "smtps://smtp.invalid:465",
  });
  expect(env).not.toHaveProperty("BACKUP_WRITER");
});

it("fails when the release exits during startup", async () => {
  const data = dataDirectory("crashes");
  await expect(checkRestore(release, data, 15_000, await freePort())).resolves.toBe(false);
});

it("fails and stops the release when it never reports healthy", async () => {
  const data = dataDirectory("starting");
  await expect(checkRestore(release, data, 1_500, await freePort())).resolves.toBe(false);
  expect(stopped(data)).toBe(true);
});
