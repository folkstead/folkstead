import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { memberAccessListSchema, memberDirectorySchema } from "#members/contracts";
import { profileDateEntry, profileDateField, profileDateSettings, profileDatesLifecycle, ProfileDatesModule } from "#profile-dates/api";
import { memberExtensions } from "#platform/api";
import { openFeatureTestApp } from "#platform/api-testing";
import type { FeatureTestApp } from "#platform/api-testing";
import { membership, user } from "#platform/api/schema";
import { MembersModule } from "./members.module.js";

// What suspension does to the rest of the app (discussions, invitations) is checked with the whole app in
// apps/api/src/members/member-suspension.spec.ts.
let app: FeatureTestApp;
let owner = "";
let memberAccountId = "";
let secondMemberAccountId = "";
let unverifiedAccountId = "";
let revokedAccountId = "";
let accessFixtureAccountId = "";
let firstCommunityId = "";
let secondCommunityId = "";
let firstMembershipId = "";

beforeAll(async () => {
  app = await openFeatureTestApp((db, auth) => [MembersModule.register(db, auth, { databasePath: join(tmpdir(), "folkstead-members-test.sqlite") }, memberExtensions({ lifecycle: [profileDatesLifecycle] })), ProfileDatesModule.register(db, auth)]);
  const ownerAccountId = app.register("members-owner@example.test");
  memberAccountId = app.register("members-user@example.test");
  secondMemberAccountId = app.register("members-second@example.test");
  unverifiedAccountId = app.register("members-unverified@example.test");
  app.db.update(user).set({ emailVerified: false }).where(eq(user.id, unverifiedAccountId)).run();
  revokedAccountId = app.register("members-revoked@example.test");
  accessFixtureAccountId = app.register("members-access-fixture@example.test");
  owner = app.signIn("members-owner@example.test");
  firstCommunityId = app.createCommunity(ownerAccountId, "Members first", "Organizer");
  secondCommunityId = app.createCommunity(ownerAccountId, "Members second", "Organizer");
  firstMembershipId = randomUUID();
  app.db.insert(membership).values({
    id: firstMembershipId, communityId: firstCommunityId, accountId: memberAccountId,
    displayName: "zoe", role: "member", createdAt: new Date("2025-03-15T12:00:00Z"),
  }).run();
});

it("returns only active verified members in deterministic case-insensitive order and stays scoped", async () => {
  const secondMembershipId = randomUUID();
  app.db.insert(membership).values({
    id: secondMembershipId, communityId: firstCommunityId, accountId: secondMemberAccountId,
    displayName: "Ada", role: "member", createdAt: new Date(),
  }).run();
  const unverifiedId = randomUUID();
  app.db.insert(membership).values({
    id: unverifiedId, communityId: firstCommunityId, accountId: unverifiedAccountId,
    displayName: "Hidden", role: "member", createdAt: new Date(),
  }).run();
  const revokedMembershipId = randomUUID();
  app.db.insert(membership).values({
    id: revokedMembershipId, communityId: firstCommunityId, accountId: revokedAccountId,
    displayName: "Revoked", role: "member", status: "revoked", createdAt: new Date(),
  }).run();
  const response = await app.request(`/api/communities/${firstCommunityId}/members`, { cookie: owner });
  expect(response.status).toBe(200);
  const directory = memberDirectorySchema.parse(await response.json());
  expect((await app.request(`/api/communities/${firstCommunityId}/members/${unverifiedId}/profile`, { cookie: owner })).status).toBe(404);
  expect(directory.viewerMembershipId).not.toBe(firstMembershipId);
  expect(directory.members.map(({ displayName }) => displayName)).toEqual(["Ada", "Organizer", "zoe"]);
  expect(directory.members.find(({ displayName }) => displayName === "Ada")?.membershipId).toBe(secondMembershipId);
  expect(directory.members.find(({ displayName }) => displayName === "zoe")?.membershipId).toBe(firstMembershipId);
  expect((await app.request(`/api/communities/${secondCommunityId}/members/${firstMembershipId}/profile`, { cookie: owner })).status).toBe(404);
  const secondDirectory = await app.request(`/api/communities/${secondCommunityId}/members`, { cookie: owner });
  expect(memberDirectorySchema.parse(await secondDirectory.json()).members.map(({ displayName }) => displayName)).toEqual(["Organizer"]);

  const member = app.signIn("members-user@example.test");
  const memberDirectory = await app.request(`/api/communities/${firstCommunityId}/members`, { cookie: member });
  expect(memberDirectory.status).toBe(200);
  expect(memberDirectorySchema.parse(await memberDirectory.json())).toEqual({ ...directory, viewerMembershipId: firstMembershipId });
  expect((await app.request(`/api/communities/${secondCommunityId}/members`, { cookie: member })).status).toBe(404);

  const revokedViewer = app.signIn("members-revoked@example.test");
  expect((await app.request(`/api/communities/${firstCommunityId}/members`, { cookie: revokedViewer })).status).toBe(404);
  expect((await app.request(`/api/communities/${firstCommunityId}/members`)).status).toBe(401);
});

it("lets owners suspend and restore ordinary members without losing profile sharing", async () => {
  const member = app.signIn("members-user@example.test");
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
    membershipId: firstMembershipId, displayName: "zoe", role: "member", status: "active", accessVersion: 0, lastActiveOn: null,
    setupStatus: "pending", usualTimesSet: false, notificationsStatus: "unknown",
  });
  expect(access.members.find(({ role }) => role === "owner")).toMatchObject({
    displayName: "Organizer", role: "owner", status: "active",
  });
  expect((await app.request(`/api/communities/${firstCommunityId}/members/access`, { cookie: member })).status).toBe(404);

  const before = await app.request(`/api/communities/${firstCommunityId}/members/${firstMembershipId}/profile`, { cookie: owner });
  expect(before.status).toBe(200);
  expect(await before.json()).toMatchObject({ memberSince: "2025-03", fields: [{ id: fieldId, value: "02-03" }] });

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
  expect((await app.request(`/api/communities/${secondCommunityId}/profile-dates/me`, { cookie: member })).status).toBe(200);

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
  expect(await after.json()).toMatchObject({ memberSince: "2025-03", fields: [{ id: fieldId, value: "02-03" }] });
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
