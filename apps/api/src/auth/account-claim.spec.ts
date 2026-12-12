import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { accountChangedCode, accountHeader, accountQuery } from "../../../../libs/contracts/src/account.js";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";

const release = "https://android.folkstead.app";

describe("a request that names the account it was made for", () => {
  let app: TestApp;
  let first: string;
  let second: string;
  let firstId: string;
  let secondId: string;
  let communityId: string;

  async function accountId(cookie: string) {
    const response = await app.request("/api/session", { cookie });
    const id = response.headers.get(accountHeader);
    if (!id) throw new Error("Expected the account header");
    return id;
  }

  beforeAll(async () => {
    app = await openTestApp({ nativeOrigins: [release] });
    await app.register("first-claim@example.test");
    await app.register("second-claim@example.test");
    first = await app.signIn("first-claim@example.test");
    second = await app.signIn("second-claim@example.test");
    firstId = await accountId(first);
    secondId = await accountId(second);
    const created = await app.request("/api/communities", {
      cookie: first, headers: { "idempotency-key": randomUUID() },
      json: { name: "Claim club", purpose: "Check stale tabs", guidelines: "Be kind.", displayName: "Owner", theme: "grove" },
    });
    expect(created.status).toBe(201);
    const body: unknown = await created.json();
    if (typeof body !== "object" || body === null || !("id" in body) || typeof body.id !== "string") throw new Error("Expected a community id");
    communityId = body.id;
  });
  afterAll(async () => { await app?.close(); });

  const threads = () => `/api/communities/${communityId}/threads`;
  const claim = (id: string) => ({ [accountHeader]: id });

  it("names the account on a guarded response", async () => {
    expect(firstId).not.toBe(secondId);
    expect((await app.request(threads(), { cookie: first })).headers.get(accountHeader)).toBe(firstId);
  });

  it("refuses a read for another account before any controller runs", async () => {
    const response = await app.request(threads(), { cookie: first, headers: claim(secondId) });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ code: accountChangedCode });
  });

  it("refuses a write for another account and persists nothing", async () => {
    const refused = await app.request(threads(), {
      cookie: first, headers: { ...claim(secondId), "idempotency-key": randomUUID() }, json: { title: "Stale topic", body: "Written by a stale tab." },
    });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ code: accountChangedCode });
    const edit = await app.request(`/api/communities/${communityId}/settings/details`, {
      method: "PATCH", cookie: first, headers: claim(secondId),
      json: { name: "Renamed", purpose: "Changed", guidelines: "Changed", expected: { name: "Claim club", purpose: "Check stale tabs", guidelines: "Be kind." } },
    });
    expect(edit.status).toBe(409);
    expect(await app.request(`/api/communities/${communityId}/chat/community/messages/${randomUUID()}`, { cookie: first, method: "DELETE", headers: claim(secondId), json: {} }).then((response) => response.status)).toBe(409);
    const listed = await (await app.request(threads(), { cookie: first })).text();
    expect(listed).not.toContain("Stale topic");
    const community = await (await app.request("/api/me/communities", { cookie: first })).text();
    expect(community).toContain("Claim club");
    expect(community).not.toContain("Renamed");
  });

  it("accepts the matching ID and no ID", async () => {
    expect((await app.request(threads(), { cookie: first, headers: claim(firstId) })).status).toBe(200);
    expect((await app.request(threads(), { cookie: first })).status).toBe(200);
    const written = await app.request(threads(), {
      cookie: first, headers: { ...claim(firstId), "idempotency-key": randomUUID() }, json: { title: "Matching topic", body: "Written by the right tab." },
    });
    expect(written.status).toBe(201);
  });

  it("keeps the sign-in check first", async () => {
    expect((await app.request(threads(), { headers: claim(firstId) })).status).toBe(401);
  });

  it("checks an event stream through the query parameter", async () => {
    const path = `/api/communities/${communityId}/chat/community/events`;
    const refused = await app.request(`${path}?${accountQuery}=${secondId}`, { cookie: first });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ code: accountChangedCode });
    const controller = new AbortController();
    const accepted = await app.request(`${path}?${accountQuery}=${firstId}`, { cookie: first, signal: controller.signal });
    expect(accepted.status).toBe(200);
    expect(accepted.headers.get("content-type")).toContain("text/event-stream");
    controller.abort();
    const direct = await app.request(`/api/communities/${communityId}/direct-messages/events?${accountQuery}=${secondId}`, { cookie: first });
    expect(direct.status).toBe(409);
    const search = await app.request(`/api/communities/${communityId}/chat/search?q=a&${accountQuery}=${secondId}`, { cookie: first });
    expect(search.status).toBe(409);
  });

  it("refuses the session check for another account", async () => {
    const response = await app.request("/api/session", { cookie: first, headers: claim(secondId) });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ code: accountChangedCode });
  });

  it("refuses sign-out and settings calls for another account and keeps the session", async () => {
    const signOut = await app.request("/api/auth/sign-out", { cookie: first, json: {}, headers: claim(secondId) });
    expect(signOut.status).toBe(409);
    expect(await signOut.json()).toEqual({ code: accountChangedCode });
    expect((await app.request("/api/session", { cookie: first })).status).toBe(200);
    const session = await app.request("/api/auth/get-session", { cookie: first, headers: claim(secondId) });
    expect(session.status).toBe(409);
    const own = await app.request("/api/auth/sign-out", { cookie: first, json: {}, headers: claim(firstId) });
    expect(own.status).toBe(200);
  });

  it("allows and exposes the header for native origins", async () => {
    const preflight = await app.request("/api/session", {
      method: "OPTIONS", headers: { origin: release, "access-control-request-method": "GET", "access-control-request-headers": accountHeader },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-headers")).toContain(accountHeader);
    const cookie = await app.signIn("second-claim@example.test");
    const response = await app.request("/api/session", { cookie, headers: { origin: release } });
    expect(response.headers.get("access-control-expose-headers")).toBe(accountHeader);
    expect(response.headers.get(accountHeader)).toBe(secondId);
  });
});
