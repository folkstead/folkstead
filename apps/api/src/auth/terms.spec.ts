import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { membership, user } from "#platform/api/schema";
import { currentTermsVersion, termsSummary } from "#contracts/legal";
import { virtueCrewIdentity } from "../db/schema.js";
import { addMember, createCommunity, createPerson } from "../testing/community-world.js";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";

let app: TestApp;
beforeAll(async () => { app = await openTestApp(); });
afterAll(async () => app?.close());

function account(id: string) {
  return app.db.select().from(user).where(eq(user.id, id)).get();
}

it("records the version shown at email signup and refuses an outdated signup", async () => {
  const start = Date.now();
  const { accountId } = await createPerson(app, "new@example.test");
  const row = account(accountId);
  expect(row?.termsVersion).toBe(currentTermsVersion);
  expect(row?.termsAcceptedAt?.getTime()).toBeGreaterThanOrEqual(start);
  const stale = await app.request("/api/auth/sign-up/email", {
    json: { email: "old@example.test", password: "long-test-password", name: "Old", ageConfirmed: true, termsVersion: "old" },
  });
  expect(stale.status).toBe(400);
});

it("blocks an open session across API and auth until it accepts the current version", async () => {
  const { accountId, cookie } = await createPerson(app, "return@example.test");
  expect((await app.request("/api/session", { cookie })).status).toBe(200);
  app.db.update(user).set({ termsVersion: "old", termsAcceptedAt: new Date(0) }).where(eq(user.id, accountId)).run();
  for (const path of ["/api/session", "/api/me/communities", "/api/auth/get-session", "/api/auth/list-sessions"]) {
    const blocked = await app.request(path, { cookie });
    expect(blocked.status).toBe(403);
    expect(await blocked.json()).toMatchObject({ code: "TERMS_ACCEPTANCE_REQUIRED" });
  }
  const skipped = await app.request("/api/auth/update-user", { cookie, json: { name: "Skipped" } });
  expect(skipped.status).toBe(403);
  expect(account(accountId)?.name).not.toBe("Skipped");
  expect(await (await app.request("/api/terms", { cookie })).json()).toMatchObject({
    version: currentTermsVersion, summary: termsSummary, deletesOnDecline: false,
  });
  expect((await app.request("/api/terms/accept", { cookie, json: { version: "old" } })).status).toBe(400);
  expect(account(accountId)?.termsVersion).toBe("old");
  expect((await app.request("/api/terms/accept", { cookie, json: { version: currentTermsVersion } })).ok).toBe(true);
  expect(account(accountId)?.termsAcceptedAt?.getTime()).toBeGreaterThan(0);
  expect((await app.request("/api/session", { cookie })).status).toBe(200);
});

it("signs out on decline and lets the account come back", async () => {
  const email = "later@example.test";
  const { accountId, cookie } = await createPerson(app, email);
  app.db.update(user).set({ termsVersion: "old" }).where(eq(user.id, accountId)).run();
  expect((await app.request("/api/terms/decline", { cookie, json: { deleteAccount: false } })).ok).toBe(true);
  expect((await app.request("/api/session", { cookie })).status).toBe(401);
  expect(account(accountId)?.termsVersion).toBe("old");
  const again = await app.signIn(email);
  expect((await app.request("/api/session", { cookie: again })).status).toBe(403);
  expect((await app.request("/api/auth/sign-out", { cookie: again, json: {} })).ok).toBe(true);
});

it("deletes only a first-time imported account on explicit decline and retains anonymous history", async () => {
  const owner = await createPerson(app, "owner@example.test");
  const communityId = await createCommunity(app, owner, "Garden");
  const person = await createPerson(app, "import@example.test");
  const { accountId, cookie } = person;
  const membershipId = addMember(app, communityId, person, "Imported");
  app.db.insert(virtueCrewIdentity).values({ communityId, membershipId, sourceKind: "member", sourceId: 7 }).run();
  app.db.update(user).set({ termsVersion: null, termsAcceptedAt: null }).where(eq(user.id, accountId)).run();
  expect(await (await app.request("/api/terms", { cookie })).json()).toMatchObject({ deletesOnDecline: true });
  expect((await app.request("/api/terms/decline", { cookie, json: { deleteAccount: false } })).status).toBe(409);
  expect((await app.request("/api/terms/decline", { cookie, json: { deleteAccount: true } })).ok).toBe(true);
  expect(account(accountId)).toBeUndefined();
  expect(app.db.select().from(membership).where(eq(membership.id, membershipId)).get()).toMatchObject({
    accountId: null, displayName: "Former member", status: "revoked",
  });
});

it("keeps an imported account after its first acceptance, even with an old decline page", async () => {
  const owner = await createPerson(app, "other-owner@example.test");
  const communityId = await createCommunity(app, owner, "Other Garden");
  const person = await createPerson(app, "return-import@example.test");
  const { accountId, cookie } = person;
  const membershipId = addMember(app, communityId, person, "Returning");
  app.db.insert(virtueCrewIdentity).values({ communityId, membershipId, sourceKind: "member", sourceId: 8 }).run();
  app.db.update(user).set({ termsVersion: "old" }).where(eq(user.id, accountId)).run();
  expect(await (await app.request("/api/terms", { cookie })).json()).toMatchObject({ deletesOnDecline: false });
  expect((await app.request("/api/terms/decline", { cookie, json: { deleteAccount: true } })).status).toBe(409);
  expect((await app.request("/api/terms/decline", { cookie, json: { deleteAccount: false } })).ok).toBe(true);
  expect(account(accountId)?.termsVersion).toBe("old");
});
