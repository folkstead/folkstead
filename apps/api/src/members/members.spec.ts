import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { memberAccessListSchema, memberDirectorySchema } from "../../../../libs/contracts/src/members.js";
import { profileDateEntry, profileDateField, profileDateSettings } from "#profile-dates/api";
import { openTestApp } from "../testing/test-app.js";
import { membership, user } from "#platform/api/schema";
import type { TestApp } from "../testing/test-app.js";

let app: TestApp;
let owner = "";
let memberAccountId = "";
let secondMemberAccountId = "";
let accessFixtureAccountId = "";
let firstCommunityId = "";
let secondCommunityId = "";
let firstMembershipId = "";

beforeAll(async () => {
  app = await openTestApp();
  await app.register("members-owner@example.test");
  await app.register("members-user@example.test");
  await app.register("members-second@example.test");
  await app.register("members-unverified@example.test", false);
  await app.register("members-revoked@example.test");
  await app.register("members-access-fixture@example.test");
  owner = await app.signIn("members-owner@example.test");
  const account = app.db.select({ id: user.id }).from(user).where(eq(user.email, "members-user@example.test")).get();
  if (!account) throw new Error("Missing member fixture account");
  memberAccountId = account.id;
  const secondAccount = app.db.select({ id: user.id }).from(user).where(eq(user.email, "members-second@example.test")).get();
  if (!secondAccount) throw new Error("Missing second member fixture account");
  secondMemberAccountId = secondAccount.id;
  const accessFixture = app.db.select({ id: user.id }).from(user).where(eq(user.email, "members-access-fixture@example.test")).get();
  if (!accessFixture) throw new Error("Missing access fixture account");
  accessFixtureAccountId = accessFixture.id;
  async function create(name: string) {
    const response = await app.request("/api/communities", {
      cookie: owner, headers: { "idempotency-key": randomUUID() },
      json: { name, purpose: "Spend time together", guidelines: "Be kind", displayName: "Organizer", theme: "grove" },
    });
    expect(response.status).toBe(201);
    return communitySchema.parse(await response.json()).id;
  }
  firstCommunityId = await create("Members first");
  secondCommunityId = await create("Members second");
  firstMembershipId = randomUUID();
  app.db.insert(membership).values({
    id: firstMembershipId, communityId: firstCommunityId, accountId: memberAccountId,
    displayName: "zoe", role: "member", createdAt: new Date(),
  }).run();
});

it("returns only active verified members in deterministic case-insensitive order and stays scoped", async () => {
  const secondMembershipId = randomUUID();
  app.db.insert(membership).values({
    id: secondMembershipId, communityId: firstCommunityId, accountId: secondMemberAccountId,
    displayName: "Ada", role: "member", createdAt: new Date(),
  }).run();
  const unverified = app.db.select({ id: user.id }).from(user).where(eq(user.email, "members-unverified@example.test")).get();
  if (!unverified) throw new Error("Missing unverified fixture account");
  const revoked = app.db.select({ id: user.id }).from(user).where(eq(user.email, "members-revoked@example.test")).get();
  if (!revoked) throw new Error("Missing revoked fixture account");
  app.db.insert(membership).values({
    id: randomUUID(), communityId: firstCommunityId, accountId: unverified.id,
    displayName: "Hidden", role: "member", createdAt: new Date(),
  }).run();
  const revokedMembershipId = randomUUID();
  app.db.insert(membership).values({
    id: revokedMembershipId, communityId: firstCommunityId, accountId: revoked.id,
    displayName: "Revoked", role: "member", status: "revoked", createdAt: new Date(),
  }).run();
  const response = await app.request(`/api/communities/${firstCommunityId}/members`, { cookie: owner });
  expect(response.status).toBe(200);
  const directory = memberDirectorySchema.parse(await response.json());
  expect(directory.viewerMembershipId).not.toBe(firstMembershipId);
  expect(directory.members.map(({ displayName }) => displayName)).toEqual(["Ada", "Organizer", "zoe"]);
  expect(directory.members.find(({ displayName }) => displayName === "Ada")?.membershipId).toBe(secondMembershipId);
  expect(directory.members.find(({ displayName }) => displayName === "zoe")?.membershipId).toBe(firstMembershipId);
  expect((await app.request(`/api/communities/${secondCommunityId}/members/${firstMembershipId}/profile`, { cookie: owner })).status).toBe(404);
  const secondDirectory = await app.request(`/api/communities/${secondCommunityId}/members`, { cookie: owner });
  expect(memberDirectorySchema.parse(await secondDirectory.json()).members.map(({ displayName }) => displayName)).toEqual(["Organizer"]);

  const member = await app.signIn("members-user@example.test");
  const memberDirectory = await app.request(`/api/communities/${firstCommunityId}/members`, { cookie: member });
  expect(memberDirectory.status).toBe(200);
  expect(memberDirectorySchema.parse(await memberDirectory.json())).toEqual({ ...directory, viewerMembershipId: firstMembershipId });
  expect((await app.request(`/api/communities/${secondCommunityId}/members`, { cookie: member })).status).toBe(404);

  const revokedViewer = await app.signIn("members-revoked@example.test");
  expect((await app.request(`/api/communities/${firstCommunityId}/members`, { cookie: revokedViewer })).status).toBe(404);
  expect((await app.request(`/api/communities/${firstCommunityId}/members`)).status).toBe(401);
});

it("lets owners suspend and restore ordinary members without losing profile sharing", async () => {
  const member = await app.signIn("members-user@example.test");
  const secondCommunityMembershipId = randomUUID();
  app.db.insert(membership).values({
    id: secondCommunityMembershipId, communityId: secondCommunityId, accountId: memberAccountId,
    displayName: "Zoe elsewhere", role: "member", createdAt: new Date(),
  }).run();
  const fieldId = randomUUID();
  app.db.insert(profileDateSettings).values({ communityId: firstCommunityId, revision: 1 }).run();
  app.db.insert(profileDateField).values({
    id: fieldId, communityId: firstCommunityId, sectionId: null, name: "Birthday", helpText: "",
    format: "month-day", archived: false, position: 0,
  }).run();
  app.db.insert(profileDateEntry).values({
    communityId: firstCommunityId, membershipId: firstMembershipId, fieldId,
    value: "02-03", shared: true, version: 1,
  }).run();

  const list = await app.request(`/api/communities/${firstCommunityId}/members/access`, { cookie: owner });
  expect(list.status).toBe(200);
  const access = memberAccessListSchema.parse(await list.json());
  expect(access.members.find(({ membershipId }) => membershipId === firstMembershipId)).toEqual({
    membershipId: firstMembershipId, displayName: "zoe", role: "member", status: "active", accessVersion: 0,
  });
  expect(access.members.find(({ role }) => role === "owner")).toMatchObject({
    displayName: "Organizer", role: "owner", status: "active",
  });
  expect((await app.request(`/api/communities/${firstCommunityId}/members/access`, { cookie: member })).status).toBe(404);

  const before = await app.request(`/api/communities/${firstCommunityId}/members/${firstMembershipId}/profile`, { cookie: owner });
  expect(before.status).toBe(200);
  expect(await before.json()).toMatchObject({ fields: [{ id: fieldId, value: "02-03" }] });

  const suspended = await app.request(`/api/communities/${firstCommunityId}/members/${firstMembershipId}/access`, {
    method: "PATCH", cookie: owner, json: { status: "suspended", expectedAccessVersion: 0 },
  });
  expect(suspended.status).toBe(200);
  expect(await suspended.json()).toMatchObject({ membershipId: firstMembershipId, status: "suspended", accessVersion: 1 });
  const suspendedDirectoryResponse = await app.request(`/api/communities/${firstCommunityId}/members`, { cookie: owner });
  const suspendedDirectory = memberDirectorySchema.parse(await suspendedDirectoryResponse.json());
  expect(suspendedDirectory.members.some(({ membershipId }) => membershipId === firstMembershipId)).toBe(false);
  expect((await app.request(`/api/communities/${firstCommunityId}/members/${firstMembershipId}/profile`, { cookie: owner })).status).toBe(404);
  expect((await app.request(`/api/communities/${firstCommunityId}/profile-dates/me`, { cookie: member })).status).toBe(404);
  expect((await app.request(`/api/communities/${firstCommunityId}/threads`, {
    cookie: member, headers: { "idempotency-key": randomUUID() }, json: { title: "Blocked", body: "Blocked" },
  })).status).toBe(404);
  expect((await app.request(`/api/communities/${secondCommunityId}/profile-dates/me`, { cookie: member })).status).toBe(200);

  const memberEmail = "members-user@example.test";
  expect((await app.request(`/api/communities/${firstCommunityId}/invitations/generate`, {
    cookie: owner, json: { email: memberEmail },
  })).status).toBe(409);
  expect((await app.request(`/api/communities/${firstCommunityId}/members/${firstMembershipId}/access`, {
    method: "PATCH", cookie: owner, json: { status: "active", expectedAccessVersion: 0 },
  })).status).toBe(409);

  const restored = await app.request(`/api/communities/${firstCommunityId}/members/${firstMembershipId}/access`, {
    method: "PATCH", cookie: owner, json: { status: "active", expectedAccessVersion: 1 },
  });
  expect(restored.status).toBe(200);
  expect(await restored.json()).toMatchObject({ membershipId: firstMembershipId, status: "active", accessVersion: 2 });
  const after = await app.request(`/api/communities/${firstCommunityId}/members/${firstMembershipId}/profile`, { cookie: owner });
  expect(after.status).toBe(200);
  expect(await after.json()).toMatchObject({ fields: [{ id: fieldId, value: "02-03" }] });
});

it("rejects owner, revoked, cross-community, stale, and ineligible member access transitions", async () => {
  const targetMembershipId = randomUUID();
  app.db.insert(membership).values({
    id: targetMembershipId, communityId: firstCommunityId, accountId: accessFixtureAccountId,
    displayName: "Access fixture", role: "member", createdAt: new Date(),
  }).run();
  const ownerMembership = app.db.select({ id: membership.id }).from(membership)
    .where(and(eq(membership.communityId, firstCommunityId), eq(membership.role, "owner"))).get();
  if (!ownerMembership) throw new Error("Missing owner membership");
  expect((await app.request(`/api/communities/${firstCommunityId}/members/${ownerMembership.id}/access`, {
    method: "PATCH", cookie: owner, json: { status: "suspended", expectedAccessVersion: 0 },
  })).status).toBe(404);
  expect((await app.request(`/api/communities/${secondCommunityId}/members/${targetMembershipId}/access`, {
    method: "PATCH", cookie: owner, json: { status: "suspended", expectedAccessVersion: 0 },
  })).status).toBe(404);

  const suspended = await app.request(`/api/communities/${firstCommunityId}/members/${targetMembershipId}/access`, {
    method: "PATCH", cookie: owner, json: { status: "suspended", expectedAccessVersion: 0 },
  });
  expect(suspended.status).toBe(200);
  app.db.update(user).set({ emailVerified: false }).where(eq(user.id, accessFixtureAccountId)).run();
  const ineligible = await app.request(`/api/communities/${firstCommunityId}/members/${targetMembershipId}/access`, {
    method: "PATCH", cookie: owner, json: { status: "active", expectedAccessVersion: 1 },
  });
  expect(ineligible.status).toBe(409);
  expect(await ineligible.json()).toMatchObject({ code: "MEMBER_ACCESS_UNAVAILABLE" });
  app.db.update(user).set({ emailVerified: true }).where(eq(user.id, accessFixtureAccountId)).run();
  app.db.update(user).set({ status: "suspended" }).where(eq(user.id, accessFixtureAccountId)).run();
  const suspendedAccount = await app.request(`/api/communities/${firstCommunityId}/members/${targetMembershipId}/access`, {
    method: "PATCH", cookie: owner, json: { status: "active", expectedAccessVersion: 1 },
  });
  expect(suspendedAccount.status).toBe(409);
  expect(await suspendedAccount.json()).toMatchObject({ code: "MEMBER_ACCESS_UNAVAILABLE" });
  app.db.update(user).set({ status: "active" }).where(eq(user.id, accessFixtureAccountId)).run();
  app.db.update(membership).set({ status: "revoked" }).where(eq(membership.id, targetMembershipId)).run();
  expect((await app.request(`/api/communities/${firstCommunityId}/members/${targetMembershipId}/access`, {
    method: "PATCH", cookie: owner, json: { status: "active", expectedAccessVersion: 1 },
  })).status).toBe(404);
});

afterAll(async () => app?.close());
