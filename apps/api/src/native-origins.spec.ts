import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readConfig } from "./config.js";
import { openTestApp } from "./testing/test-app.js";
import type { TestApp } from "./testing/test-app.js";

const release = "https://android.folkstead.app";
const debug = "http://localhost";
const production = {
  NODE_ENV: "production",
  FOLKSTEAD_ORIGIN: "https://folkstead.example.test",
  BETTER_AUTH_SECRET: "0123456789abcdef0123456789abcdef",
  FOLKSTEAD_SMTP_URL: "smtps://api_token:secret-token@smtp.example.test:465",
  FOLKSTEAD_SMTP_FROM: "no-reply@folkstead.example.test",
};

describe("native origin configuration", () => {
  let scratch: string;
  beforeAll(() => { scratch = mkdtempSync(join(tmpdir(), "folkstead-native-config-")); });
  afterAll(() => { rmSync(scratch, { recursive: true, force: true }); });
  const prod = (native?: string) => readConfig({ ...production, FOLKSTEAD_DATA_DIR: join(scratch, "data"), ...(native === undefined ? {} : { FOLKSTEAD_NATIVE_ORIGINS: native }) });
  const dev = (native: string) => readConfig({ FOLKSTEAD_DATA_DIR: join(scratch, "dev"), FOLKSTEAD_NATIVE_ORIGINS: native });

  it("defaults to no native origins", () => {
    expect(prod().config.nativeOrigins).toEqual([]);
    expect(prod("").config.nativeOrigins).toEqual([]);
    expect(prod("  ").config.nativeOrigins).toEqual([]);
  });

  it("accepts the release origin in production and trims and dedupes entries", () => {
    expect(prod(release).config.nativeOrigins).toEqual([release]);
    expect(prod(` ${release} , ${release}`).config.nativeOrigins).toEqual([release]);
  });

  it("accepts the debug origin only outside production", () => {
    expect(dev(`${release},${debug}`).config.nativeOrigins).toEqual([release, debug]);
    expect(() => prod(debug)).toThrow("FOLKSTEAD_NATIVE_ORIGINS");
  });

  it.each([
    production.FOLKSTEAD_ORIGIN, release + "/", release + "/app", release + ":8443", "http://android.folkstead.app",
    "https://localhost", "http://localhost:5173", "*", "null", `${release},https://evil.example`, `${release},,`,
  ])("rejects %s", (value) => {
    expect(() => dev(value)).toThrow("FOLKSTEAD_NATIVE_ORIGINS");
    expect(() => prod(value)).toThrow("FOLKSTEAD_NATIVE_ORIGINS");
  });
});

describe("native app origins over HTTP", () => {
  let native: TestApp;
  let plain: TestApp;
  let demo: TestApp;
  beforeAll(async () => {
    native = await openTestApp({ nativeOrigins: [release, debug] });
    plain = await openTestApp();
    demo = await openTestApp({ demo: true, nativeOrigins: [debug] });
    await native.register("native@example.test");
    await native.register("other@example.test");
    await plain.register("plain@example.test");
  });
  afterAll(async () => {
    await native?.close();
    await plain?.close();
    await demo?.close();
  });

  const preflight = (app: TestApp, origin: string, path = "/api/session") => app.request(path, {
    method: "OPTIONS", headers: { origin, "access-control-request-method": "POST", "access-control-request-headers": "content-type,idempotency-key" },
  });

  it("lets a configured native origin read credentialed responses", async () => {
    for (const origin of [release, debug]) {
      const response = await native.request("/api/health", { headers: { origin } });
      expect(response.status).toBe(200);
      expect(response.headers.get("access-control-allow-origin")).toBe(origin);
      expect(response.headers.get("access-control-allow-credentials")).toBe("true");
      expect(response.headers.get("vary")?.toLowerCase()).toContain("origin");
    }
  });

  it("varies on origin but grants nothing to other origins", async () => {
    for (const origin of ["https://evil.example", "http://127.0.0.1:5173", "https://android.folkstead.app/"]) {
      const response = await native.request("/api/health", { headers: { origin } });
      expect(response.headers.get("access-control-allow-origin")).toBeNull();
      expect(response.headers.get("access-control-allow-credentials")).toBeNull();
      expect(response.headers.get("vary")?.toLowerCase()).toContain("origin");
    }
  });

  it("answers preflight from native origins only", async () => {
    const accepted = await preflight(native, release);
    expect(accepted.status).toBe(204);
    expect(accepted.headers.get("access-control-allow-origin")).toBe(release);
    expect(accepted.headers.get("access-control-allow-credentials")).toBe("true");
    expect(accepted.headers.get("access-control-allow-methods")).toBe("GET, HEAD, POST, PUT, PATCH, DELETE");
    expect(accepted.headers.get("access-control-allow-headers"))
      .toBe("content-type, idempotency-key, x-expected-logo-version, x-photo-consent, x-folkstead-account, x-folkstead-delete-account");
    expect(accepted.headers.get("access-control-max-age")).toBe("600");
    expect(accepted.headers.get("vary")?.toLowerCase()).toContain("origin");
    const rejected = await preflight(native, "https://evil.example");
    expect([...rejected.headers.keys()].filter((name) => name.startsWith("access-control-"))).toEqual([]);
    const web = await preflight(native, "http://127.0.0.1:5173");
    expect(web.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("signs in from a native origin with the same cookie attributes as the web origin", async () => {
    const attributes = (value: string | undefined) => value?.split(";").slice(1).map((part) => part.trim().replace(/^Expires=.*$/i, "Expires").replace(/^Max-Age=.*$/i, "Max-Age")).sort();
    const body = { email: "native@example.test", password: "long-test-password" };
    const web = await native.request("/api/auth/sign-in/email", { json: body });
    const app = await native.request("/api/auth/sign-in/email", { json: body, headers: { origin: release } });
    expect(app.status).toBe(200);
    expect(app.headers.get("access-control-allow-origin")).toBe(release);
    expect(app.headers.get("access-control-allow-credentials")).toBe("true");
    const cookie = app.headers.getSetCookie().find((value) => value.startsWith("better-auth.session_token="));
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect(attributes(cookie)).toEqual(attributes(web.headers.getSetCookie().find((value) => value.startsWith("better-auth.session_token="))));
    const session = await native.request("/api/session", { headers: { origin: release }, cookie: (cookie ?? "").split(";", 1).join("") });
    expect(session.status).toBe(200);
    expect(session.headers.get("access-control-allow-origin")).toBe(release);
  });

  it("still rejects writes from every other origin without CORS headers", async () => {
    const body = { email: "native@example.test", password: "long-test-password" };
    for (const origin of ["https://evil.example", "https://android.folkstead.app/", "http://localhost:5173", "null"]) {
      const response = await native.request("/api/auth/sign-in/email", { json: body, headers: { origin } });
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ code: "INVALID_ORIGIN" });
      expect(response.headers.get("access-control-allow-origin")).toBeNull();
    }
    const missing = await native.request("/api/communities", { json: {}, headers: { origin: "" } });
    expect(missing.status).toBe(403);
  });

  it("carries the headers on streamed chat events", async () => {
    const cookie = await native.signIn("native@example.test");
    const community = await native.request("/api/communities", {
      cookie, headers: { "idempotency-key": crypto.randomUUID() },
      json: { name: "Native club", purpose: "Check native streaming", guidelines: "Be kind.", displayName: "Owner", theme: "grove" },
    });
    expect(community.status).toBe(201);
    const created: unknown = await community.json();
    if (typeof created !== "object" || created === null || !("id" in created) || typeof created.id !== "string") throw new Error("Expected a community id");
    const controller = new AbortController();
    const stream = await native.request(`/api/communities/${created.id}/chat/community/events`, { cookie, headers: { origin: release }, signal: controller.signal });
    expect(stream.status).toBe(200);
    expect(stream.headers.get("content-type")).toContain("text/event-stream");
    expect(stream.headers.get("access-control-allow-origin")).toBe(release);
    expect(stream.headers.get("access-control-allow-credentials")).toBe("true");
    controller.abort();
  });

  async function createCommunity(cookie: string) {
    const response = await native.request("/api/communities", {
      cookie, headers: { "idempotency-key": crypto.randomUUID() },
      json: { name: "Native club", purpose: "Check native access", guidelines: "Be kind.", displayName: "Owner", theme: "grove" },
    });
    expect(response.status).toBe(201);
    const created: unknown = await response.json();
    if (typeof created !== "object" || created === null || !("id" in created) || typeof created.id !== "string") throw new Error("Expected a community id");
    return created.id;
  }

  it("keeps the dev inbox out of reach of native origins but leaves other dev routes open", async () => {
    const inbox = await native.request("/api/dev/inbox", { headers: { origin: release } });
    expect(inbox.status).toBe(200);
    expect(inbox.headers.get("access-control-allow-origin")).toBeNull();
    expect(inbox.headers.get("access-control-allow-credentials")).toBeNull();
    for (const path of ["/api/dev/inbox", "/api/dev/inbox/", "/API/dev/Inbox"]) {
      for (const origin of [release, debug]) {
        const probe = await native.request(path, { method: "OPTIONS", headers: { origin, "access-control-request-method": "GET" } });
        expect(probe.status).not.toBe(204);
        expect([...probe.headers.keys()].filter((name) => name.startsWith("access-control-"))).toEqual([]);
        const read = await native.request(path, { headers: { origin } });
        expect(read.headers.get("access-control-allow-origin")).toBeNull();
      }
    }
    const web = await native.request("/api/dev/inbox");
    expect(web.status).toBe(200);
    const seeded = await demo.request("/api/dev/demo", { headers: { origin: debug } });
    expect(seeded.status).toBe(200);
    expect(seeded.headers.get("access-control-allow-origin")).toBe(debug);
    expect(seeded.headers.get("access-control-allow-credentials")).toBe("true");
    const demoPreflight = await demo.request("/api/dev/demo/enter/anyone", { method: "OPTIONS", headers: { origin: debug, "access-control-request-method": "POST" } });
    expect(demoPreflight.status).toBe(204);
    expect(demoPreflight.headers.get("access-control-allow-origin")).toBe(debug);
  });

  it("keeps CORS headers on error responses so the app can read them", async () => {
    const unauthenticated = await native.request("/api/session", { headers: { origin: release } });
    expect(unauthenticated.status).toBe(401);
    const failedSignIn = await native.request("/api/auth/sign-in/email", { json: { email: "native@example.test", password: "wrong-password-value" }, headers: { origin: release } });
    expect(failedSignIn.status).toBeGreaterThanOrEqual(400);
    const owner = await native.signIn("native@example.test");
    const stranger = await native.signIn("other@example.test");
    const id = await createCommunity(owner);
    const refused = await native.request("/api/communities/" + id, { cookie: stranger, headers: { origin: release } });
    expect(refused.status).toBe(404);
    const missing = await native.request("/api/nothing-here", { headers: { origin: release } });
    expect(missing.status).toBe(404);
    for (const response of [unauthenticated, failedSignIn, refused, missing]) {
      expect(response.headers.get("access-control-allow-origin")).toBe(release);
      expect(response.headers.get("access-control-allow-credentials")).toBe("true");
    }
  });

  it("answers preflight for logo uploads and auth routes", async () => {
    const logo = await native.request("/api/communities/any/logo", {
      method: "OPTIONS",
      headers: { origin: release, "access-control-request-method": "PUT", "access-control-request-headers": "content-type,x-expected-logo-version" },
    });
    expect(logo.status).toBe(204);
    expect(logo.headers.get("access-control-allow-origin")).toBe(release);
    expect(logo.headers.get("access-control-allow-methods")).toContain("PUT");
    expect(logo.headers.get("access-control-allow-headers")).toContain("x-expected-logo-version");
    const auth = await preflight(native, debug, "/api/auth/sign-in/email");
    expect(auth.status).toBe(204);
    expect(auth.headers.get("access-control-allow-origin")).toBe(debug);
    expect(auth.headers.get("access-control-allow-credentials")).toBe("true");
  });

  it("lets a native origin make the same PATCH writes as the web origin", async () => {
    const owner = await native.signIn("native@example.test");
    const id = await createCommunity(owner);
    const path = "/api/communities/" + id + "/settings/appearance";
    const fromApp = await native.request(path, { method: "PATCH", cookie: owner, headers: { origin: debug }, json: { theme: "ink", expectedTheme: "grove" } });
    expect(fromApp.status).toBe(200);
    expect(fromApp.headers.get("access-control-allow-origin")).toBe(debug);
    const fromWeb = await native.request(path, { method: "PATCH", cookie: owner, json: { theme: "grove", expectedTheme: "ink" } });
    expect(fromWeb.status).toBe(200);
    expect(fromWeb.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("changes nothing when no native origin is configured", async () => {
    for (const origin of [release, debug, "http://127.0.0.1:5173"]) {
      const response = await plain.request("/api/health", { headers: { origin } });
      expect([...response.headers.keys()].filter((name) => name.startsWith("access-control-"))).toEqual([]);
      expect(response.headers.get("vary")).toBeNull();
    }
    const options = await preflight(plain, release);
    expect([...options.headers.keys()].filter((name) => name.startsWith("access-control-"))).toEqual([]);
    expect(options.headers.get("vary")).toBeNull();
    const write = await plain.request("/api/auth/sign-in/email", { json: { email: "plain@example.test", password: "long-test-password" }, headers: { origin: release } });
    expect(write.status).toBe(403);
    expect(write.headers.get("access-control-allow-origin")).toBeNull();
  });
});
