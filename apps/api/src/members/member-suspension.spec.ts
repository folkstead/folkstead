import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { openTestApp } from "../testing/test-app.js";
import { membership, user } from "#platform/api/schema";
import type { TestApp } from "../testing/test-app.js";

// Members is tested in libs/members/api; this checks, with the whole app, that a suspended member cannot post in
// Discussions and cannot be invited again until restored.
let app: TestApp;

beforeAll(async () => { app = await openTestApp(); });
afterAll(async () => app?.close());

it("blocks a suspended member from discussions and from a new invitation", async () => {
  for (const email of ["suspension-owner@example.test", "suspension-member@example.test"]) await app.register(email);
  const owner = await app.signIn("suspension-owner@example.test");
  const member = await app.signIn("suspension-member@example.test");
  const created = await app.request("/api/communities", {
    cookie: owner, headers: { "idempotency-key": randomUUID() },
    json: { name: "Member suspension", purpose: "Spend time together", guidelines: "Be kind", displayName: "Organizer", theme: "grove" },
  });
  expect(created.status).toBe(201);
  const communityId = communitySchema.parse(await created.json()).id;
  const account = app.db.select({ id: user.id }).from(user).where(eq(user.email, "suspension-member@example.test")).get();
  if (!account) throw new Error("Missing fixture account");
  const membershipId = randomUUID();
  app.db.insert(membership).values({ id: membershipId, communityId, accountId: account.id, displayName: "zoe", role: "member", createdAt: new Date() }).run();

  const suspended = await app.request(`/api/communities/${communityId}/members/${membershipId}/access`, {
    method: "PATCH", cookie: owner, json: { status: "suspended", expectedAccessVersion: 0 },
  });
  expect(suspended.status).toBe(200);
  expect((await app.request(`/api/communities/${communityId}/threads`, {
    cookie: member, headers: { "idempotency-key": randomUUID() }, json: { title: "Blocked", body: "Blocked" },
  })).status).toBe(404);
  expect((await app.request(`/api/communities/${communityId}/invitations/generate`, {
    cookie: owner, json: { email: "suspension-member@example.test" },
  })).status).toBe(409);
});
