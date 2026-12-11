import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { run } from "./folkstead-backup-cloud.ts";

const bytes = "synthetic archive bytes";
const digest = createHash("md5").update(bytes).digest("base64");
const name = "hourly/20261211T193000Z-01234567-89ab-cdef-0123-456789abcdef.tar.gz";
const env = {
  BACKUP_PROJECT: "fixture-project",
  BACKUP_BUCKET: "fixture-bucket",
  BACKUP_WRITER: "writer@fixture-project.iam.gserviceaccount.com",
};

interface Call {
  url: URL;
  init: RequestInit;
}

function headers(init: RequestInit) {
  return new Headers(init.headers);
}

function fakeCloud(storage: (call: Call) => Response) {
  const calls: Call[] = [];
  async function fetcher(input: string | URL, init: RequestInit) {
    const call = { url: new URL(input), init };
    calls.push(call);
    expect(init.redirect).toBe("error");
    if (call.url.href === "http://169.254.169.254/computeMetadata/v1/instance/service-accounts/default/token") {
      return Promise.resolve(Response.json({ access_token: "vm-token" }));
    }
    if (call.url.hostname === "iamcredentials.googleapis.com") {
      return Promise.resolve(Response.json({ accessToken: "writer-token" }));
    }
    if (call.url.hostname === "monitoring.googleapis.com") return Promise.resolve(Response.json({}));
    return Promise.resolve(storage(call));
  }
  return { calls, fetcher };
}

let scratch: string;
let archive: string;
let errors: string[];

beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), "folkstead-cloud-test-"));
  archive = join(scratch, "fixture.tar.gz");
  writeFileSync(archive, bytes);
  errors = [];
  vi.spyOn(console, "error").mockImplementation((message: unknown) => { errors.push(String(message)); });
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(scratch, { recursive: true, force: true });
});

describe("backup upload", () => {
  it("creates a checksum-verified object as the writer without a read probe", async () => {
    const cloud = fakeCloud(() => Response.json({ name, size: String(bytes.length), md5Hash: digest }));
    await expect(run(["upload", archive, name], env, cloud.fetcher)).resolves.toBe(0);

    const [metadata, credentials, upload] = cloud.calls;
    expect(cloud.calls).toHaveLength(3);
    expect(metadata && headers(metadata.init).get("Metadata-Flavor")).toBe("Google");
    expect(credentials && decodeURIComponent(credentials.url.href)).toBe(
      `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${env.BACKUP_WRITER}:generateAccessToken`,
    );
    expect(credentials && headers(credentials.init).get("Authorization")).toBe("Bearer vm-token");
    expect(upload?.url.origin + (upload?.url.pathname ?? "")).toBe(
      "https://storage.googleapis.com/upload/storage/v1/b/fixture-bucket/o",
    );
    expect(Object.fromEntries(upload?.url.searchParams ?? [])).toEqual({ uploadType: "media", ifGenerationMatch: "0", name });
    expect(upload && headers(upload.init).get("Authorization")).toBe("Bearer writer-token");
    expect(upload && headers(upload.init).get("X-Goog-Hash")).toBe(`md5=${digest}`);
    expect(upload?.init.method).toBe("POST");
    const body = upload?.init.body;
    expect(body).toBeInstanceOf(Blob);
    if (body instanceof Blob) expect(await body.text()).toBe(bytes);
  });

  it.each([
    ["a rejected create", () => new Response("writer-token", { status: 412 })],
    ["a corrupted object", () => Response.json({ name, size: String(bytes.length), md5Hash: "wrong" })],
  ])("fails on %s without logging credentials", async (_label, storage) => {
    const cloud = fakeCloud(storage);
    await expect(run(["upload", archive, name], env, cloud.fetcher)).resolves.toBe(1);
    expect(errors).toContain("Could not upload the backup archive");
    expect(errors.join("\n")).not.toMatch(/writer-token|vm-token/);
  });

  it("only writes under the hourly prefix", async () => {
    const cloud = fakeCloud(() => { throw new Error("Storage must not be called"); });
    await expect(run(["upload", archive, "nightly/other.tar.gz"], env, cloud.fetcher)).resolves.toBe(1);
    expect(cloud.calls.every(({ url }) => url.hostname !== "storage.googleapis.com")).toBe(true);
  });

  it("refuses to run without its settings", async () => {
    const cloud = fakeCloud(() => { throw new Error("Storage must not be called"); });
    await expect(run(["upload", archive, name], { ...env, BACKUP_BUCKET: "" }, cloud.fetcher)).resolves.toBe(1);
    expect(cloud.calls).toHaveLength(0);
  });
});

describe("last-success gauges", () => {
  it.each(["backup", "restore"])("publishes the %s gauge as a Unix timestamp", async (job) => {
    const now = new Date("2026-12-11T19:30:00Z");
    const cloud = fakeCloud(() => { throw new Error("Storage must not be called"); });
    await expect(run(["metric", job], env, cloud.fetcher, () => now)).resolves.toBe(0);

    const metric = cloud.calls[1];
    expect(metric?.url.href).toBe("https://monitoring.googleapis.com/v3/projects/fixture-project/timeSeries");
    expect(metric && headers(metric.init).get("Authorization")).toBe("Bearer vm-token");
    const body = metric?.init.body;
    expect(typeof body).toBe("string");
    expect(typeof body === "string" ? JSON.parse(body) : undefined).toEqual({
      timeSeries: [{
        metric: { type: `custom.googleapis.com/folkstead/${job}_last_success` },
        resource: { type: "global", labels: { project_id: "fixture-project" } },
        points: [{ interval: { endTime: now.toISOString() }, value: { doubleValue: now.getTime() / 1000 } }],
      }],
    });
  });

  it("rejects unknown jobs", async () => {
    const cloud = fakeCloud(() => { throw new Error("Storage must not be called"); });
    await expect(run(["metric", "deploy"], env, cloud.fetcher)).resolves.toBe(1);
    expect(errors).toContain("Could not publish the last-success metric");
  });
});
