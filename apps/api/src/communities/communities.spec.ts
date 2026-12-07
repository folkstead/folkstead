import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { communitiesSchema, communitySchema } from "../../../../libs/contracts/src/community.js";
import { community, membership } from "../db/schema.js";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";

const draft = {
  name: "The Sunday Table",
  purpose: "Good food and shared stories.",
  displayName: "Alex",
  guidelines: "Respect each other’s privacy.",
  theme: "grove",
};
let app: TestApp;
let ownerCookie: string;
let outsiderCookie: string;

beforeAll(async () => {
  app = await openTestApp();
  await app.register("owner@example.test");
  await app.register("outsider@example.test");
  ownerCookie = await app.signIn("owner@example.test");
  outsiderCookie = await app.signIn("outsider@example.test");
});

afterAll(async () => app?.close());

function create(json: object = draft, cookie = ownerCookie) {
  return app.request("/api/communities", { cookie, json, headers: { "idempotency-key": randomUUID() } });
}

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
  expect(await summary.json()).toEqual(first);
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
