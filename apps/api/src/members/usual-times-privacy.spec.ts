import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { openTestApp } from "../testing/test-app.js";
import { membership, user } from "#platform/api/schema";
import type { TestApp } from "../testing/test-app.js";

// Usual Times is tested in libs/usual-times/api; this checks, with the whole app, that Members never shows them.
let app: TestApp;

beforeAll(async () => { app = await openTestApp(); });
afterAll(async () => app?.close());

it("does not expose usual times through profile or directory responses", async () => {
  for (const email of ["utp-owner@example.test", "utp-alice@example.test"]) await app.register(email);
  const owner = await app.signIn("utp-owner@example.test");
  const alice = await app.signIn("utp-alice@example.test");
  const created = await app.request("/api/communities", {
    cookie: owner, headers: { "idempotency-key": randomUUID() },
    json: { name: "Usual times privacy", purpose: "Make plans", guidelines: "Be kind", displayName: "Organizer", theme: "grove" },
  });
  expect(created.status).toBe(201);
  const communityId = communitySchema.parse(await created.json()).id;
  const aliceAccount = app.db.select({ id: user.id }).from(user).where(eq(user.email, "utp-alice@example.test")).get();
  if (!aliceAccount) throw new Error("Missing fixture account");
  const aliceMembershipId = randomUUID();
  app.db.insert(membership).values({ id: aliceMembershipId, communityId, accountId: aliceAccount.id, displayName: "Alice", role: "member", createdAt: new Date() }).run();

  const slots = [{ day: "mon", part: "morning" }, { day: "sun", part: "evening" }];
  expect((await app.request("/api/account/usual-times", { method: "PUT", json: { slots }, cookie: alice })).status).toBe(200);
  const profile = await app.request("/api/communities/" + communityId + "/members/" + aliceMembershipId + "/profile", { cookie: owner });
  expect(profile.status).toBe(200);
  const directory = await app.request("/api/communities/" + communityId + "/members", { cookie: owner });
  expect(directory.status).toBe(200);
  for (const response of [profile, directory]) {
    expect(JSON.stringify(await response.json())).not.toMatch(/usual|slots|morning|evening|reminder/i);
  }
});
