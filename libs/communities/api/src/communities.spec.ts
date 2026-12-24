import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { communitiesSchema, communitySchema, communityViewSchema } from "#contracts/community";
import { community, membership, user } from "#platform/api";
import { openFeatureTestApp } from "#platform/api-testing";
import type { FeatureTestApp } from "#platform/api-testing";
import { CommunitiesModule } from "./communities.module.js";

const draft = {
  name: "The Sunday Table",
  purpose: "Good food and shared stories.",
  displayName: "Alex",
  guidelines: "Respect each other’s privacy.",
  theme: "grove",
};
// Logo uploads go through the app's upload limit, and display names cross into Invitations and Members, so both are
// tested with the whole app in apps/api/src/communities.

let app: FeatureTestApp;
let ownerCookie: string;
let outsiderCookie: string;
let outsiderId: string;

beforeAll(async () => {
  app = await openFeatureTestApp((db, auth) => [CommunitiesModule.register(db, auth, join(tmpdir(), "folkstead-logos-" + randomUUID()))]);
  app.register("owner@example.test");
  outsiderId = app.register("outsider@example.test");
  ownerCookie = app.signIn("owner@example.test");
  outsiderCookie = app.signIn("outsider@example.test");
});

afterAll(async () => app?.close());

function create(json: object = draft, cookie = ownerCookie) {
  return app.request("/api/communities", { cookie, json, headers: { "idempotency-key": randomUUID() } });
}

it("lets only the account claim the second-community prompt, once even across concurrent arrivals", async () => {
  app.register("switch-prompt@example.test");
  const cookie = app.signIn("switch-prompt@example.test");
  const make = async (name: string) => communitySchema.parse(await (await create({ ...draft, name }, cookie)).json());
  const claim = (id: string, as = cookie) => app.request(`/api/me/communities/${id}/switching-prompt`, { method: "POST", cookie: as });
  const first = await make("First switch prompt");
  expect(await (await claim(first.id)).json()).toEqual({ show: false });
  const second = await make("Second switch prompt");
  const third = await make("Third switch prompt");
  expect((await claim(second.id, outsiderCookie)).status).toBe(404);
  expect(await (await claim(first.id)).json()).toEqual({ show: false });
  expect(await (await claim(third.id)).json()).toEqual({ show: false });
  const arrivals = await Promise.all([claim(second.id), claim(second.id)]);
  expect(await Promise.all(arrivals.map((response) => response.json()))).toEqual(
    expect.arrayContaining([{ show: true }, { show: false }]),
  );
  expect(await (await claim(second.id)).json()).toEqual({ show: false });
  app.db.update(membership).set({ status: "suspended" }).where(eq(membership.communityId, second.id)).run();
  expect((await claim(second.id)).status).toBe(404);
});

it("creates an owner profile and returns only the caller's communities", async () => {
  const created = await create();
  expect(created.status).toBe(201);
  const first = communitySchema.parse(await created.json());
  expect(first).toMatchObject({ slug: "the-sunday-table", membership: { displayName: "Alex", role: "owner" } });
  const second = communitySchema.parse(await (await create({ ...draft, name: "Another Table", displayName: "Sasha" })).json());
  expect(second.membership.displayName).toBe("Sasha");
  expect(JSON.stringify(second)).not.toMatch(/owner@example|Platform identity|Alex/);
  const own = await app.request("/api/me/communities", { cookie: ownerCookie });
  expect(communitiesSchema.parse(await own.json())).toEqual(expect.arrayContaining([first, second]));
  const outsider = await app.request("/api/me/communities", { cookie: outsiderCookie });
  expect(await outsider.json()).toEqual([]);
  const summary = await app.request("/api/communities/" + first.slug, { cookie: ownerCookie });
  const { activityClaim, ...details } = communityViewSchema.parse(await summary.json());
  expect(activityClaim).toMatch(/^[a-f0-9]{64}$/);
  expect(details).toEqual(first);
  const forbidden = await app.request("/api/communities/" + first.slug, { cookie: outsiderCookie });
  const missing = await app.request("/api/communities/missing", { cookie: outsiderCookie });
  expect(forbidden.status).toBe(404);
  expect(await forbidden.json()).toEqual(await missing.json());
});

it("returns field errors and rolls back a community when owner creation fails", async () => {
  const invalid = await create({ ...draft, name: " ", theme: "unknown" });
  expect(invalid.status).toBe(400);
  const errors: unknown = await invalid.json();
  expect(errors).toHaveProperty("code", "INVALID_INPUT");
  expect(errors).toHaveProperty("fieldErrors.name");
  expect(errors).toHaveProperty("fieldErrors.theme");
  app.db.run(sql`CREATE TRIGGER test_abort_owner BEFORE INSERT ON membership
    WHEN NEW.display_name = 'Should roll back' BEGIN SELECT RAISE(ABORT, 'fixture failure'); END`);
  try {
    const failed = await create({ ...draft, name: "Rollback fixture", displayName: "Should roll back" });
    expect(failed.status).toBe(500);
    expect(app.db.select().from(community).where(eq(community.name, "Rollback fixture")).get()).toBeUndefined();
  } finally {
    app.db.run(sql`DROP TRIGGER test_abort_owner`);
  }
});

it("assigns independent slugs under concurrent creates of the same name and observes membership suspension", async () => {
  const responses = await Promise.all([create({ ...draft, name: "Shared name" }), create({ ...draft, name: "Shared name" })]);
  expect(responses.map((response) => response.status)).toEqual([201, 201]);
  const results = await Promise.all(responses.map(async (response) => communitySchema.parse(await response.json())));
  expect(new Set(results.map((result) => result.slug)).size).toBe(2);

  const created = results.at(0);
  if (!created) throw new Error("Expected a community");
  app.db.update(membership).set({ status: "suspended" }).where(eq(membership.communityId, created.id)).run();
  const summary = await app.request("/api/communities/" + created.slug, { cookie: ownerCookie });
  expect(summary.status).toBe(404);
  const rows = communitiesSchema.parse(await (await app.request("/api/me/communities", { cookie: ownerCookie })).json());
  expect(rows.some((row) => row.id === created.id)).toBe(false);
});

it("returns the original community on concurrent/repeated creation and scopes operation keys to the creator", async () => {
  const key = randomUUID();
  const request = (json = draft, cookie = ownerCookie, operationKey: string = key) =>
    app.request("/api/communities", { cookie, json, headers: { "idempotency-key": operationKey } });

  const writes = await Promise.all([request(), request()]);
  expect(writes.map((response) => response.status)).toEqual([201, 201]);
  const [first, replay] = await Promise.all(writes.map(async (response) => communitySchema.parse(await response.json())));
  expect(replay).toEqual(first);
  const changed = await request({ ...draft, displayName: "A different name" });
  expect(changed.status).toBe(409);
  expect(await changed.json()).toHaveProperty("code", "CREATE_OPERATION_CONFLICT");
  const outsider = communitySchema.parse(await (await request(draft, outsiderCookie)).json());
  expect(outsider.id).not.toBe(first?.id);
  const another = communitySchema.parse(await (await request(draft, ownerCookie, randomUUID())).json());
  expect(another.id).not.toBe(first?.id);
  expect((await request(draft, ownerCookie, "invalid")).status).toBe(400);
  expect((await app.request("/api/communities", { cookie: ownerCookie, json: draft })).status).toBe(400);
  if (!first) throw new Error("Expected original community");
  app.db.update(membership).set({ status: "revoked" }).where(eq(membership.communityId, first.id)).run();
  expect((await request()).status).toBe(404);
});

it("updates community details and appearance independently, keeping the original slug", async () => {
  const created = communitySchema.parse(await (await create({ ...draft, name: "Original Settings" })).json());
  const path = "/api/communities/" + created.id + "/settings/";
  const expected = { name: created.name, purpose: created.purpose, guidelines: created.guidelines };
  const updated = { name: "Updated Settings", purpose: "Welcome new neighbors.", guidelines: "Respect privacy." };
  const [details, appearance] = await Promise.all([
    app.request(path + "details", { method: "PATCH", cookie: ownerCookie, json: { ...updated, expected } }),
    app.request(path + "appearance", { method: "PATCH", cookie: ownerCookie, json: { theme: "ink", expectedTheme: "grove" } }),
  ]);
  expect([details.status, appearance.status]).toEqual([200, 200]);
  const saved = await app.request("/api/communities/" + created.slug, { cookie: ownerCookie });
  expect(communitySchema.parse(await saved.json())).toMatchObject({ ...updated, slug: created.slug, theme: "ink" });
  const invalid = await app.request(path + "details", { method: "PATCH", cookie: ownerCookie, json: { ...updated, name: " ", expected: updated } });
  expect(invalid.status).toBe(400);
  expect(await invalid.json()).toHaveProperty("fieldErrors.name");
  expect((await app.request(path + "appearance", { method: "PATCH", cookie: ownerCookie, json: { theme: "yellow", expectedTheme: "ink" } })).status).toBe(400);
});

it.each([{ kind: "new", legacy: false }, { kind: "legacy", legacy: true }])("matches $kind creation retries against the original request after settings are edited", async ({ kind, legacy }) => {
  const operationKey = randomUUID();
  const original = { ...draft, name: kind + " Settings Replay" };
  const request = (json: object) => app.request("/api/communities", { cookie: ownerCookie, json, headers: { "idempotency-key": operationKey } });
  const created = communitySchema.parse(await (await request(original)).json());
  if (legacy) app.db.update(membership).set({ createRequestFingerprint: null }).where(eq(membership.communityId, created.id)).run();
  const path = "/api/communities/" + created.id + "/settings/";
  const expected = { name: original.name, purpose: original.purpose, guidelines: original.guidelines };
  const updatedName = "Edited Settings Replay";
  expect((await app.request(path + "details", { method: "PATCH", cookie: ownerCookie, json: { ...expected, name: updatedName, expected } })).status).toBe(200);
  expect((await app.request(path + "appearance", { method: "PATCH", cookie: ownerCookie, json: { theme: "ink", expectedTheme: "grove" } })).status).toBe(200);
  const replay = await request(original);
  expect(replay.status).toBe(201);
  expect(communitySchema.parse(await replay.json())).toMatchObject({ id: created.id, slug: created.slug, name: updatedName, theme: "ink" });
  const changed = await request({ ...original, name: updatedName, theme: "ink" });
  expect(changed.status).toBe(409);
  expect(await changed.json()).toHaveProperty("code", "CREATE_OPERATION_CONFLICT");
});

it("allows a settings retry and rejects a competing draft based on stale community values", async () => {
  const created = communitySchema.parse(await (await create({ ...draft, name: "Concurrent Settings" })).json());
  const path = "/api/communities/" + created.id + "/settings/";
  const appearance = (theme: string) => app.request(path + "appearance", { method: "PATCH", cookie: ownerCookie, json: { theme, expectedTheme: "grove" } });
  const writes = await Promise.all([appearance("ink"), appearance("clay")]);
  expect(writes.map(({ status }) => status).sort()).toEqual([200, 409]);
  const winner = writes.find(({ status }) => status === 200);
  if (!winner) throw new Error("Expected one appearance update to succeed");
  const saved = communitySchema.parse(await winner.json());
  expect((await appearance(saved.theme)).status).toBe(200);
  const expected = { name: created.name, purpose: created.purpose, guidelines: created.guidelines };
  const details = (name: string) => app.request(path + "details", { method: "PATCH", cookie: ownerCookie, json: { ...expected, name, expected } });
  expect((await details("Current Name")).status).toBe(200);
  const stale = await details("Competing Name");
  expect(stale.status).toBe(409);
  expect(await stale.json()).toHaveProperty("code", "COMMUNITY_SETTINGS_CONFLICT");
  expect((await details("Current Name")).status).toBe(200);
});

it("restricts community settings writes to the active owner of that community", async () => {
  const created = communitySchema.parse(await (await create({ ...draft, name: "Restricted Settings" })).json());
  const foreign = communitySchema.parse(await (await create({ ...draft, name: "Foreign Settings" }, outsiderCookie)).json());
  const path = "/api/communities/" + created.id + "/settings/";
  const appearance = { method: "PATCH", json: { theme: "ink", expectedTheme: "grove" } };
  expect((await app.request(path + "appearance", appearance)).status).toBe(401);
  expect((await app.request(path + "appearance", { ...appearance, cookie: outsiderCookie })).status).toBe(404);
  expect((await app.request("/api/communities/" + foreign.id + "/settings/appearance", { ...appearance, cookie: ownerCookie })).status).toBe(404);
  const otherAccount = app.db.select().from(user).where(eq(user.email, "outsider@example.test")).get();
  if (!otherAccount) throw new Error("Expected a member account");
  app.db.insert(membership).values({ id: randomUUID(), communityId: created.id, accountId: otherAccount.id,
    role: "member", displayName: "Visitor", createdAt: new Date() }).run();
  expect((await app.request(path + "appearance", { ...appearance, cookie: outsiderCookie })).status).toBe(404);
  const expected = { name: created.name, purpose: created.purpose, guidelines: created.guidelines };
  const details = { method: "PATCH", json: { ...expected, name: "Unauthorized Name", expected } };
  expect((await app.request(path + "details", { ...details, cookie: outsiderCookie })).status).toBe(404);
  app.db.update(membership).set({ status: "suspended" }).where(eq(membership.communityId, created.id)).run();
  expect((await app.request(path + "details", { ...details, cookie: ownerCookie })).status).toBe(404);
});

it("stores the creator's device zone, defaults to UTC for an older client, and rejects an invalid zone", async () => {
  const withZone = communitySchema.parse(await (await create({ ...draft, name: "Zoned Table", timeZone: "Pacific/Auckland" })).json());
  expect(withZone.timeZone).toBe("Pacific/Auckland");
  const without = communitySchema.parse(await (await create({ ...draft, name: "Older Client Table" })).json());
  expect(without.timeZone).toBe("UTC");
  const invalid = await create({ ...draft, name: "Invalid Zone Table", timeZone: "Not/AZone" });
  expect(invalid.status).toBe(400);
  expect(await invalid.json()).toHaveProperty("fieldErrors.timeZone");
  const summary = await app.request("/api/communities/" + withZone.slug, { cookie: ownerCookie });
  expect(communitySchema.parse(await summary.json()).timeZone).toBe("Pacific/Auckland");
});

it("does not count the device zone in the creation retry, so a retry from a travelling device returns the community", async () => {
  const operationKey = randomUUID();
  const request = (timeZone?: string) => app.request("/api/communities", {
    cookie: ownerCookie, json: { ...draft, name: "Travelling Table", ...(timeZone ? { timeZone } : {}) }, headers: { "idempotency-key": operationKey },
  });
  const first = communitySchema.parse(await (await request("Asia/Tokyo")).json());
  const retry = await request("Europe/Berlin");
  expect(retry.status).toBe(201);
  expect(communitySchema.parse(await retry.json())).toMatchObject({ id: first.id, timeZone: "Asia/Tokyo" });
  expect(communitySchema.parse(await (await request()).json()).id).toBe(first.id);
});

it("lets only the owner change the time zone, with the expected-value conflict check", async () => {
  const created = communitySchema.parse(await (await create({ ...draft, name: "Zone Settings", timeZone: "Europe/Paris" })).json());
  const foreign = communitySchema.parse(await (await create({ ...draft, name: "Foreign Zone" }, outsiderCookie)).json());
  const path = "/api/communities/" + created.id + "/settings/time-zone";
  const change = (timeZone: string, expectedTimeZone: string, cookie = ownerCookie) =>
    app.request(path, { method: "PATCH", cookie, json: { timeZone, expectedTimeZone } });

  expect((await change("Asia/Tokyo", "Europe/Paris", "")).status).toBe(401);
  expect((await change("Asia/Tokyo", "Europe/Paris", outsiderCookie)).status).toBe(404);
  expect((await app.request("/api/communities/" + foreign.id + "/settings/time-zone", {
    method: "PATCH", cookie: ownerCookie, json: { timeZone: "Asia/Tokyo", expectedTimeZone: "UTC" },
  })).status).toBe(404);
  expect(communitySchema.parse(await (await app.request("/api/communities/" + foreign.slug, { cookie: outsiderCookie })).json()).timeZone).toBe("UTC");

  const saved = await change("Asia/Tokyo", "Europe/Paris");
  expect(saved.status).toBe(200);
  expect(communitySchema.parse(await saved.json())).toMatchObject({ id: created.id, timeZone: "Asia/Tokyo", name: "Zone Settings" });
  // A retry of the same save is a no-op, and a stale draft conflicts.
  expect((await change("Asia/Tokyo", "Europe/Paris")).status).toBe(200);
  const stale = await change("America/Chicago", "Europe/Paris");
  expect(stale.status).toBe(409);
  expect(await stale.json()).toHaveProperty("code", "COMMUNITY_SETTINGS_CONFLICT");
  const invalid = await change("Not/AZone", "Asia/Tokyo");
  expect(invalid.status).toBe(400);
  expect(await invalid.json()).toHaveProperty("fieldErrors.timeZone");
  expect(app.db.select({ zone: community.timeZone }).from(community).where(eq(community.id, created.id)).get()).toEqual({ zone: "Asia/Tokyo" });
});

it("no longer serves the settings the Features page replaced, and keeps Chat history", async () => {
  const created = communitySchema.parse(await (await create({ ...draft, name: "Replaced Settings" })).json());
  for (const setting of ["chat-notices", "chat-photos", "direct-message-photos", "direct-messages"]) {
    const path = "/api/communities/" + created.id + "/settings/" + setting;
    expect((await app.request(path, { cookie: ownerCookie })).status).toBe(404);
    expect((await app.request(path, { method: "PATCH", cookie: ownerCookie, json: {} })).status).toBe(404);
  }
  expect((await app.request("/api/communities/" + created.id + "/settings/chat-history", { cookie: ownerCookie })).status).toBe(200);
});

it("renames only the active community profile and preserves a legacy create retry", async () => {
  const key = randomUUID();
  const request = (json = draft) => app.request("/api/communities", {
    cookie: ownerCookie, json, headers: { "idempotency-key": key },
  });
  const first = communitySchema.parse(await (await request()).json());
  const other = communitySchema.parse(await (await create({ ...draft, displayName: "Other Alex" })).json());
  app.db.update(membership).set({ createRequestFingerprint: null }).where(eq(membership.communityId, first.id)).run();
  const path = "/api/communities/" + first.id + "/display-name/me";
  const rename = (displayName: string, expectedDisplayName = draft.displayName, cookie = ownerCookie) =>
    app.request(path, { cookie, method: "PUT", json: { displayName, expectedDisplayName } });

  expect((await rename("A new name", draft.displayName, outsiderCookie)).status).toBe(404);
  expect((await rename("A new name")).status).toBe(200);
  expect((await rename("A new name")).status).toBe(200);
  expect((await rename("Stale draft")).status).toBe(409);
  const replay = await request();
  expect(replay.status).toBe(201);
  expect(communitySchema.parse(await replay.json())).toMatchObject({ id: first.id, membership: { displayName: "A new name" } });
  expect((await request({ ...draft, displayName: "A new name" })).status).toBe(409);
  const list = communitiesSchema.parse(await (await app.request("/api/me/communities", { cookie: ownerCookie })).json());
  expect(list.find(({ id }) => id === other.id)?.membership.displayName).toBe("Other Alex");
});

it("rejects competing normalized display-name edits in the same community", async () => {
  const first = communitySchema.parse(await (await create()).json());
  app.join(first.id, outsiderId, "Robin");
  const path = "/api/communities/" + first.id + "/display-name/me";
  const responses = await Promise.all([
    app.request(path, { cookie: ownerCookie, method: "PUT", json: { displayName: "Pat Fisher", expectedDisplayName: "Alex" } }),
    app.request(path, { cookie: outsiderCookie, method: "PUT", json: { displayName: "pat   FISHER", expectedDisplayName: "Robin" } }),
  ]);
  expect(responses.map(({ status }) => status).sort()).toEqual([200, 400]);
  const conflict = responses.find(({ status }) => status === 400);
  expect(await conflict?.json()).toHaveProperty("fieldErrors.displayName", [
    "That name is already used in this community. Choose a different one.",
  ]);
});
