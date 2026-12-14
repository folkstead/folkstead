import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { readConfig } from "../config.js";
import { openMail } from "../mail/mail.service.js";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";

// Seeding stores 20 face photos in every community, so a seed or reset takes longer on a busy machine.
vi.setConfig({ testTimeout: 30_000 });

const production = {
  NODE_ENV: "production",
  FOLKSTEAD_ORIGIN: "https://folkstead.example.test",
  BETTER_AUTH_SECRET: "0123456789abcdef0123456789abcdef",
};
const smtp = {
  FOLKSTEAD_SMTP_URL: "smtps://api_token:secret-token@smtp.example.test:465",
  FOLKSTEAD_SMTP_FROM: "no-reply@folkstead.example.test",
};

let scratch: string;
beforeEach(() => { scratch = mkdtempSync(join(tmpdir(), "folkstead-hosted-demo-")); });
afterEach(() => { rmSync(scratch, { recursive: true, force: true }); });

describe("production configuration", () => {
  it("keeps ordinary production unchanged: no demo, SMTPS mail, the configured data directory", () => {
    const data = join(scratch, "data");
    const { config, mail, dataDirectory } = readConfig({ ...production, ...smtp, FOLKSTEAD_DATA_DIR: data });
    expect(config.demo).toBeUndefined();
    expect(config.local).toBe(false);
    expect(dataDirectory).toBe(data);
    expect(config.databasePath).toBe(join(data, "folkstead.sqlite"));
    expect(mail).toEqual({ url: smtp.FOLKSTEAD_SMTP_URL, from: smtp.FOLKSTEAD_SMTP_FROM });
    expect(() => readConfig({ ...production, FOLKSTEAD_DATA_DIR: data })).toThrow();
  });

  it("rejects demo mode unless it is explicitly enabled with its own data directory", () => {
    for (const value of ["true", "yes", "0", ""]) {
      expect(readConfig({ ...production, ...smtp, FOLKSTEAD_DEMO: value, FOLKSTEAD_DATA_DIR: scratch }).config.demo).toBeUndefined();
    }
    expect(() => readConfig({ ...production, FOLKSTEAD_DEMO: "1" })).toThrow("explicit FOLKSTEAD_DATA_DIR");
    expect(() => readConfig({ ...production, FOLKSTEAD_DEMO: "1", FOLKSTEAD_DATA_DIR: scratch, FOLKSTEAD_ORIGIN: "http://folkstead.example.test" }))
      .toThrow("HTTPS");
    expect(() => readConfig({ NODE_ENV: "production", FOLKSTEAD_DEMO: "1", FOLKSTEAD_DATA_DIR: scratch, FOLKSTEAD_ORIGIN: production.FOLKSTEAD_ORIGIN }))
      .toThrow();
    // Rejected configurations leave no ownership marker behind.
    expect(readdirSync(scratch)).toEqual([]);
  });

  it("never claims an existing ordinary data directory for the demo", () => {
    const real = join(scratch, "real");
    mkdirSync(real);
    writeFileSync(join(real, "folkstead.sqlite"), "real member data");
    expect(() => readConfig({ ...production, FOLKSTEAD_DEMO: "1", FOLKSTEAD_DATA_DIR: real })).toThrow("populated unmarked");
    expect(readFileSync(join(real, "folkstead.sqlite"), "utf8")).toBe("real member data");
  });

  it("uses the configured data directory for the hosted demo and keeps it out of ordinary mode", () => {
    const data = join(scratch, "demo");
    const hosted = readConfig({ ...production, FOLKSTEAD_DEMO: "1", FOLKSTEAD_DATA_DIR: data, FOLKSTEAD_WEB_PUSH: "1" });
    expect(hosted.dataDirectory).toBe(data);
    expect(hosted.config.databasePath).toBe(join(data, "folkstead.sqlite"));
    expect(hosted.config.local).toBe(false);
    expect(hosted.config.demo?.cookiePrefix).toMatch(/^folkstead-demo-[0-9a-f]{16}$/);
    expect(hosted.config.webPush).toBeUndefined();
    expect(hosted.mail).toBeUndefined();
    expect(readConfig({ ...production, FOLKSTEAD_DEMO: "1", FOLKSTEAD_DATA_DIR: data }).config.demo)
      .toEqual(hosted.config.demo);
    expect(() => readConfig({ ...production, ...smtp, FOLKSTEAD_DATA_DIR: data })).toThrow("ordinary stack");
  });
});

describe("hosted demo mail", () => {
  it("captures mail in memory instead of delivering it", async () => {
    const delivery = await openMail({ local: false, demo: { cookiePrefix: "folkstead-demo-test" } }, undefined);
    try {
      await delivery.mail.send({ to: "mary-b@demo.example.test", subject: "Verify", text: "https://folkstead.example.test/x" });
      expect(delivery.inbox?.messages).toEqual([{ to: "mary-b@demo.example.test", subject: "Verify", text: "https://folkstead.example.test/x" }]);
      expect(delivery.inbox).not.toHaveProperty("url");
    } finally { await delivery.close(); }
  });

  it("requires SMTP outside development and the demo, and has no test inbox there", async () => {
    await expect(openMail({ local: false }, undefined)).rejects.toThrow("SMTP is required");
    const delivery = await openMail({ local: false }, { url: smtp.FOLKSTEAD_SMTP_URL, from: smtp.FOLKSTEAD_SMTP_FROM });
    try { expect(delivery.inbox).toBeUndefined(); } finally { await delivery.close(); }
  });
});

describe("hosted demo app", () => {
  let hosted: TestApp;
  let ordinary: TestApp;
  beforeAll(async () => {
    hosted = await openTestApp({ demo: true, local: false });
    ordinary = await openTestApp({ local: false });
  });
  afterAll(async () => {
    await hosted?.close();
    await ordinary?.close();
  });

  it("serves seeding, persona entry with Secure cookies, and the captured inbox", async () => {
    expect((await hosted.request("/api/dev/demo")).status).toBe(200);
    expect((await hosted.request("/api/dev/demo/reset", { method: "POST" })).status).toBe(200);
    const entered = await hosted.request("/api/dev/demo/enter/mary-b", { method: "POST" });
    expect(entered.status).toBe(200);
    const session = entered.headers.getSetCookie().find((cookie) => cookie.startsWith("__Secure-folkstead-demo-test.session_token="));
    expect(session).toMatch(/; Secure/i);
    if (!session) throw new Error("Expected a hosted demo session");
    const cookie = session.split(";", 1).join("");
    expect(await (await hosted.request("/api/notifications", { cookie })).json()).toMatchObject({ deviceAlerts: "hosted-demo" });
    expect((await hosted.request("/api/notifications/key", { cookie })).status).toBe(404);
    expect((await hosted.request("/api/dev/inbox")).status).toBe(200);
    expect((await hosted.request("/api/dev/demo/seed", { method: "POST", headers: { origin: "https://attacker.example" } })).status).toBe(403);
  });

  it("exposes no demo or inbox routes in ordinary production", async () => {
    expect((await ordinary.request("/api/dev/demo")).status).toBe(404);
    expect((await ordinary.request("/api/dev/demo/reset", { method: "POST" })).status).toBe(404);
    expect((await ordinary.request("/api/dev/inbox")).status).toBe(404);
  });
});
