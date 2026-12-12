import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { generatedInvitationSchema } from "../../../../libs/contracts/src/invitation.js";
import { memberDirectorySchema } from "../../../../libs/contracts/src/members.js";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";
import { membership, user } from "#platform/api/schema";
import { assertDisplayNameAvailable } from "./display-names.js";

const duplicate = "That name is already used in this community. Choose a different one.";
let app: TestApp;
let owner = "";

beforeAll(async () => {
  app = await openTestApp();
  await app.register("names-owner@example.test");
  owner = await app.signIn("names-owner@example.test");
});

afterAll(async () => app?.close());

async function community(name: string, displayName = "Organizer") {
  const response = await app.request("/api/communities", {
    cookie: owner, headers: { "idempotency-key": randomUUID() },
    json: { name, purpose: "Spend time together", guidelines: "Be kind", displayName, theme: "grove" },
  });
  expect(response.status).toBe(201);
  return communitySchema.parse(await response.json());
}

async function invitee(email: string) {
  await app.register(email);
  return app.signIn(email);
}

async function token(communityId: string, email: string) {
  const response = await app.request(`/api/communities/${communityId}/invitations/generate`, { cookie: owner, json: { email } });
  expect(response.status).toBe(201);
  return new URL(generatedInvitationSchema.parse(await response.json()).url).pathname.split("/").pop() ?? "";
}

const join = (cookie: string, inviteToken: string, displayName: string) => app.request(`/api/invitations/${inviteToken}/accept`, {
  cookie, json: { displayName, guidelinesAccepted: true, guidelines: "Be kind" },
});

function names(communityId: string) {
  return app.db.select({ displayName: membership.displayName }).from(membership).where(eq(membership.communityId, communityId)).all().map((row) => row.displayName);
}

it("rejects a joining name used by another active member, ignoring case and spacing, without creating a membership", async () => {
  const created = await community("Names join");
  const cookie = await invitee("names-join-a@example.test");
  const inviteToken = await token(created.id, "names-join-a@example.test");
  for (const attempt of ["organizer", "  ORGANIZER  ", "Organizer  ", "Organizer\t"]) {
    const response = await join(cookie, inviteToken, attempt);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "INVALID_INPUT", fieldErrors: { displayName: [duplicate] } });
  }
  expect(names(created.id)).toEqual(["Organizer"]);
  expect((await join(cookie, inviteToken, "Fresh name")).status).toBe(201);
  expect(names(created.id).sort()).toEqual(["Fresh name", "Organizer"]);
});

it("treats internal whitespace runs and Unicode case folding as the same name", async () => {
  const created = await community("Names unicode", "Ada  Lovelace");
  const cookie = await invitee("names-unicode@example.test");
  const inviteToken = await token(created.id, "names-unicode@example.test");
  expect((await join(cookie, inviteToken, "ada lovelace")).status).toBe(400);
  expect((await join(cookie, inviteToken, "ＡＤＡ LOVELACE")).status).toBe(400);
  expect((await join(cookie, inviteToken, "Ada Lovelace II")).status).toBe(201);
});

it("lets a suspended member's name be taken and the same login reuse a name in another community", async () => {
  const created = await community("Names suspended");
  const other = await community("Names other");
  const suspendedCookie = await invitee("names-suspended@example.test");
  expect((await join(suspendedCookie, await token(created.id, "names-suspended@example.test"), "Sam")).status).toBe(201);
  const suspended = app.db.select({ id: user.id }).from(user).where(eq(user.email, "names-suspended@example.test")).get();
  if (!suspended) throw new Error("Missing account");
  app.db.update(membership).set({ status: "suspended" }).where(and(eq(membership.communityId, created.id), eq(membership.accountId, suspended.id))).run();
  const cookie = await invitee("names-suspended-taker@example.test");
  expect((await join(cookie, await token(created.id, "names-suspended-taker@example.test"), "sam")).status).toBe(201);

  const otherToken = await token(other.id, "names-suspended-taker@example.test");
  const response = await join(cookie, otherToken, "Organizer");
  expect(response.status).toBe(400);
  const body = JSON.stringify(await response.json());
  expect(body).not.toContain("Names");
  expect(body).not.toContain(created.id);
  expect((await join(cookie, otherToken, "sam")).status).toBe(201);
});

it("lets exactly one of two concurrent joins with the same name succeed", async () => {
  const created = await community("Names race");
  const firstCookie = await invitee("names-race-a@example.test");
  const secondCookie = await invitee("names-race-b@example.test");
  const firstToken = await token(created.id, "names-race-a@example.test");
  const secondToken = await token(created.id, "names-race-b@example.test");
  const results = await Promise.all([join(firstCookie, firstToken, "Pat"), join(secondCookie, secondToken, " pat ")]);
  expect(results.map(({ status }) => status).sort()).toEqual([201, 400]);
  expect(names(created.id).filter((name) => name.trim().toLowerCase() === "pat")).toHaveLength(1);
});

it("checks a rename against other active members only and ignores an unchanged name", async () => {
  const created = await community("Names rename");
  const rows = [["Robin", "active"], ["Rowan", "active"], ["Rowan", "active"], ["Quinn", "suspended"]] as const;
  const ids: string[] = [];
  for (const [index, [displayName, status]] of rows.entries()) {
    const email = `names-rename-${index}@example.test`;
    await app.register(email);
    const account = app.db.select({ id: user.id }).from(user).where(eq(user.email, email)).get();
    if (!account) throw new Error("Missing account");
    const id = randomUUID();
    ids.push(id);
    app.db.insert(membership).values({ id, communityId: created.id, accountId: account.id, displayName, status, role: "member", createdAt: new Date() }).run();
  }
  const [robin, rowan, duplicateRowan, quinn] = ids;
  if (!robin || !rowan || !duplicateRowan || !quinn) throw new Error("Missing fixtures");
  const check = (name: string, id: string, current: string) => app.db.transaction((tx) => {
    assertDisplayNameAvailable(tx, created.id, name, { membershipId: id, displayName: current });
  });
  expect(() => check("rowan", robin, "Robin")).toThrow();
  expect(() => check("Robin", robin, "Robin")).not.toThrow();
  expect(() => check("  ROBIN ", robin, "Robin")).not.toThrow();
  expect(() => check("Quinn", robin, "Robin")).not.toThrow();
  expect(() => check("Organizer", robin, "Robin")).toThrow();
  expect(() => check("Rowan", rowan, "Rowan")).not.toThrow();
  expect(() => check("ROWAN", duplicateRowan, "Rowan")).not.toThrow();
  expect(() => check("Rowan 2", duplicateRowan, "Rowan")).not.toThrow();
  expect(() => check("Robin", rowan, "Rowan")).toThrow();
  const thrown = (() => { try { check("Rowan", robin, "Robin"); } catch (error) { return error; } return undefined; })();
  expect(JSON.stringify(thrown instanceof Error ? thrown.message : thrown)).not.toContain("Names");
});

it("marks only current owners in the directory and exposes nothing else new", async () => {
  const created = await community("Names owners");
  const cookie = await invitee("names-owners-member@example.test");
  expect((await join(cookie, await token(created.id, "names-owners-member@example.test"), "Plain member")).status).toBe(201);
  const response = await app.request(`/api/communities/${created.id}/members`, { cookie });
  const directory = memberDirectorySchema.parse(await response.json());
  expect(directory.members.map(({ displayName, owner: isOwner }) => [displayName, isOwner])).toEqual([["Organizer", true], ["Plain member", false]]);
  for (const entry of directory.members) expect(Object.keys(entry).sort()).toEqual(["displayName", "membershipId", "owner"]);
  const ownerAccount = app.db.select({ id: membership.id }).from(membership).where(and(eq(membership.communityId, created.id), eq(membership.role, "owner"))).get();
  if (!ownerAccount) throw new Error("Missing owner");
  app.db.update(membership).set({ role: "member" }).where(eq(membership.id, ownerAccount.id)).run();
  const after = memberDirectorySchema.parse(await (await app.request(`/api/communities/${created.id}/members`, { cookie })).json());
  expect(after.members.every(({ owner: isOwner }) => !isOwner)).toBe(true);
});
