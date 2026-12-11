import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { memberDirectorySchema } from "../../../../libs/contracts/src/members.js";
import { membership, user } from "../db/schema.js";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";

let app: TestApp;
let owner = "";
let memberAccountId = "";
let secondMemberAccountId = "";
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
  owner = await app.signIn("members-owner@example.test");
  const account = app.db.select({ id: user.id }).from(user).where(eq(user.email, "members-user@example.test")).get();
  if (!account) throw new Error("Missing member fixture account");
  memberAccountId = account.id;
  const secondAccount = app.db.select({ id: user.id }).from(user).where(eq(user.email, "members-second@example.test")).get();
  if (!secondAccount) throw new Error("Missing second member fixture account");
  secondMemberAccountId = secondAccount.id;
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

afterAll(async () => app?.close());
