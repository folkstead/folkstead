import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createECDH, randomBytes } from "node:crypto";
import { openDirectFixture } from "../testing/direct-messages.js";
import type { DirectFixture } from "../testing/direct-messages.js";

let f: DirectFixture;

beforeAll(async () => { f = await openDirectFixture("push", { push: true }); });
afterAll(async () => { await f?.close(); });

describe("notification privacy", () => {
  it("requires sign-in and returns the caller's active communities only", async () => {
    const path = "/api/notifications";
    expect((await f.app.request(path)).status).toBe(401);
    const response = await f.app.request(path, { cookie: f.cookies.carol });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ communities: [{ id: f.communityId, limit: "full", detail: "full", muted: false }] });
  });

  it("lets only the owner set a limit, and rejects a member's choice above that limit", async () => {
    const path = `/api/communities/${f.communityId}/notifications`;
    const set = (suffix: string, cookie: string, json: object) => f.app.request(path + suffix, { cookie, method: "PUT", json });
    expect((await set("/limit", f.cookies.alice, { limit: "private" })).status).toBe(404);
    expect((await set("/limit", f.cookies.owner, { limit: "names" })).status).toBe(200);
    expect((await set("/preferences", f.cookies.alice, { detail: "full" })).status).toBe(400);
    expect((await set("/preferences", f.cookies.staff, { muted: true })).status).toBe(404);
    const response = await set("/preferences", f.cookies.alice, { detail: "private", muted: true });
    expect(await response.json()).toMatchObject({ detail: "private", muted: true, limit: "names" });
    const other = await f.app.request(`/api/communities/${f.otherCommunityId}/notifications/preferences`, { cookie: f.cookies.alice });
    expect(await other.json()).toMatchObject({ detail: "full", limit: "full", muted: false });
  });
});

function browserSubscription() {
  const key = createECDH("prime256v1");
  return {
    endpoint: `https://updates.push.services.mozilla.com/wpush/v2/${randomBytes(32).toString("base64url")}`,
    expirationTime: null,
    keys: { p256dh: key.generateKeys().toString("base64url"), auth: randomBytes(16).toString("base64url") },
  };
}

it("binds the registration to one session and clears it on sign-out", async () => {
  const path = "/api/notifications/device";
  const subscription = browserSubscription();
  const cookie = await f.app.signIn(f.email("alice"));
  const register = (session: string, endpoint = subscription.endpoint) => f.app.request(path, {
    method: "PUT", cookie: session, json: { ...subscription, endpoint },
  });
  const status = (session: string) => f.app.request(`${path}/status`, { cookie: session, json: { endpoint: subscription.endpoint } });
  expect((await register(cookie, "https://updates.push.services.mozilla.com.example.test/wpush/v2/no")).status).toBe(400);
  expect((await register(cookie)).status).toBe(200);
  expect(await (await status(cookie)).json()).toMatchObject({ on: true });
  expect(await (await status(f.cookies.alice)).json()).toMatchObject({ on: false });
  expect((await register(f.cookies.bob)).status).toBe(409);
  expect((await f.app.request("/api/auth/sign-out", { method: "POST", cookie })).status).toBe(200);
  expect((await register(f.cookies.bob)).status).toBe(200);
});
