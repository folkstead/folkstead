import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeAll, expect, it } from "vitest";
import { z } from "zod";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { communityActivity, memberReminder, membership, user } from "#platform/api/schema";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";

let app: TestApp;
let owner: string;
let admin: string;
let recipient: string;
let recipientId: string;
let recipientElsewhere: string;
let adminId: string;
let first: string;
let second: string;

function join(communityId: string, name: string, role: "admin" | "member" = "member") {
  const account = app.db.select().from(user).where(eq(user.email, `${name}@example.test`)).get();
  if (!account) throw new Error(`Missing account ${name}`);
  const id = randomUUID();
  app.db.insert(membership).values({ id, communityId, accountId: account.id, displayName: name, role, createdAt: new Date() }).run();
  return id;
}

async function createCommunity(name: string) {
  const response = await app.request("/api/communities", {
    cookie: owner, headers: { "idempotency-key": randomUUID() },
    json: { name, purpose: "Get together", guidelines: "Be kind", displayName: "Owner", theme: "grove" },
  });
  expect(response.status).toBe(201);
  return communitySchema.parse(await response.json()).id;
}

beforeAll(async () => {
  app = await openTestApp();
  for (const name of ["reminder-owner", "reminder-admin", "reminder-recipient"]) await app.register(`${name}@example.test`);
  [owner, admin, recipient] = await Promise.all([
    app.signIn("reminder-owner@example.test"), app.signIn("reminder-admin@example.test"), app.signIn("reminder-recipient@example.test"),
  ]);
  first = await createCommunity("Reminders first");
  second = await createCommunity("Reminders second");
  adminId = join(first, "reminder-admin", "admin");
  recipientId = join(first, "reminder-recipient");
  recipientElsewhere = join(second, "reminder-recipient");
});

afterAll(async () => app?.close());

const path = (community: string) => `/api/communities/${community}`;
const send = (cookie: string, community: string, member: string, kind: string, id = randomUUID(), extra = {}) => app.request(
  `${path(community)}/members/${member}/reminders`, {
    cookie, headers: { "idempotency-key": id }, json: { kind, expectedAccessVersion: 0, ...extra },
  },
);
const dismiss = (cookie: string, community: string, id: string) => app.request(
  `${path(community)}/members/me/reminders/${id}`, { cookie, method: "DELETE" },
);
async function home(cookie: string, community: string): Promise<unknown> {
  const response = await app.request(`${path(community)}/home`, { cookie });
  expect(response.status).toBe(200);
  return response.json();
}

it("accepts only fixed requests from the community owner or a delegated admin", async () => {
  expect((await send(recipient, first, adminId, "usual-times")).status).toBe(404);
  expect((await send(admin, second, recipientElsewhere, "usual-times")).status).toBe(404);
  expect((await send(owner, first, recipientElsewhere, "usual-times")).status).toBe(404);
  expect((await send(admin, first, adminId, "usual-times")).status).toBe(404);
  expect((await send(owner, first, recipientId, "arbitrary")).status).toBe(400);
  expect((await send(owner, first, recipientId, "usual-times", randomUUID(), { message: "No free text" })).status).toBe(400);

  const permission = (cookie: string, allowed: boolean) => app.request(`${path(first)}/settings/admin-permissions`, {
    cookie, method: "PATCH", json: { permission: "memberReminders", allowed, expectedAllowed: !allowed },
  });
  expect((await permission(admin, false)).status).toBe(404);
  expect((await permission(owner, false)).status).toBe(200);
  expect((await send(admin, first, recipientId, "usual-times")).status).toBe(404);
  expect((await permission(owner, true)).status).toBe(200);
});

it("deduplicates concurrent requests and keeps dismissals and retries private and scoped", async () => {
  const firstKey = randomUUID();
  const secondKey = randomUUID();
  const results = await Promise.all([send(owner, first, recipientId, "usual-times", firstKey), send(admin, first, recipientId, "usual-times", secondKey)]);
  for (const result of results) {
    expect(result.status).toBe(204);
    expect(await result.text()).toBe("");
  }
  const pending = await home(recipient, first);
  expect(pending).toMatchObject({ reminders: [{ kind: "usual-times" }] });
  const { reminders } = z.object({ reminders: z.array(z.object({ id: z.uuid() })) }).parse(pending);
  const [visible] = reminders;
  if (!visible) throw new Error("Expected one pending reminder");
  expect([firstKey, secondKey]).toContain(visible.id);
  expect(await home(recipient, second)).not.toHaveProperty("reminders");
  expect(await home(admin, first)).not.toHaveProperty("reminders");
  expect((await dismiss(admin, first, visible.id)).status).toBe(204);
  expect((await dismiss(recipient, second, visible.id)).status).toBe(204);
  expect(await home(recipient, first)).toEqual(pending);
  expect((await dismiss(recipient, first, visible.id)).status).toBe(204);
  expect((await send(owner, first, recipientId, "usual-times", firstKey)).status).toBe(204);
  expect((await send(admin, first, recipientId, "usual-times", secondKey)).status).toBe(204);
  expect(await home(recipient, first)).not.toHaveProperty("reminders");
  const newKey = randomUUID();
  expect((await send(owner, first, recipientId, "usual-times", newKey)).status).toBe(204);
  expect((await dismiss(recipient, first, visible.id)).status).toBe(204);
  expect(await home(recipient, first)).toMatchObject({ reminders: [{ id: newKey, kind: "usual-times" }] });
  expect((await dismiss(recipient, first, newKey)).status).toBe(204);
});

it("clears photo requests on upload in that community and usual times requests on account save", async () => {
  const photoReminderId = randomUUID();
  expect((await send(owner, first, recipientId, "usual-times")).status).toBe(204);
  expect((await send(owner, first, recipientId, "profile-photo", photoReminderId)).status).toBe(204);
  expect((await send(owner, second, recipientElsewhere, "profile-photo")).status).toBe(204);
  expect((await send(owner, second, recipientElsewhere, "usual-times")).status).toBe(204);
  const photo = await sharp({ create: { width: 320, height: 320, channels: 3, background: "#7b9380" } }).png().toBuffer();
  const photoPath = `${path(first)}/members/me/photo`;
  const operationKey = randomUUID();
  const upload = () => app.request(photoPath + "?x=0&y=0&size=1", {
    method: "PUT", cookie: recipient, body: new Uint8Array(photo),
    headers: { "idempotency-key": operationKey, "content-type": "application/octet-stream" },
  });
  const photoAudit = () => app.db.select().from(communityActivity).where(and(
    eq(communityActivity.communityId, first), eq(communityActivity.kind, "photo-changed"),
  )).all();
  app.db.$client.exec(`CREATE TEMP TRIGGER synthetic_reminder_failure BEFORE UPDATE OF pending ON member_reminder
    BEGIN SELECT RAISE(ABORT, 'synthetic reminder completion failure'); END`);
  try {
    expect((await upload()).status).toBe(500);
    expect(photoAudit()).toEqual([]);
    expect(await home(recipient, first)).toMatchObject({ reminders: [{ id: photoReminderId, kind: "profile-photo" }, { kind: "usual-times" }] });
  } finally {
    app.db.$client.exec("DROP TRIGGER synthetic_reminder_failure");
  }
  expect((await upload()).status).toBe(200);
  expect((await upload()).status).toBe(200);
  expect(photoAudit()).toMatchObject([{ actorId: recipientId, subjectId: recipientId }]);
  expect((await send(owner, first, recipientId, "profile-photo")).status).toBe(204);
  expect((await app.request(photoPath, { method: "DELETE", cookie: recipient })).status).toBe(204);
  expect(await home(recipient, first)).toMatchObject({ reminders: [{ kind: "usual-times" }] });
  expect((await app.request("/api/account/usual-times", { cookie: recipient, method: "PUT", json: { slots: [] } })).status).toBe(200);
  expect(await home(recipient, first)).not.toHaveProperty("reminders");
  expect(await home(recipient, second)).toMatchObject({ reminders: [{ kind: "profile-photo" }] });
});

it("does not deliver to a staged account or carry a reminder past suspension and restoration", async () => {
  const recipientAccount = eq(user.email, "reminder-recipient@example.test");
  app.db.update(user).set({ status: "staged" }).where(recipientAccount).run();
  const stagedKey = randomUUID();
  try {
    expect((await send(owner, first, recipientId, "usual-times", stagedKey)).status).toBe(204);
  } finally {
    app.db.update(user).set({ status: "active" }).where(recipientAccount).run();
  }
  expect((await send(owner, first, recipientId, "usual-times", stagedKey)).status).toBe(204);
  expect(await home(recipient, first)).not.toHaveProperty("reminders");
  expect((await send(owner, first, recipientId, "usual-times")).status).toBe(204);

  const access = (status: string, expectedAccessVersion: number) => app.request(`${path(first)}/members/${recipientId}/access`, {
    cookie: owner, method: "PATCH", json: { status, expectedAccessVersion },
  });
  expect((await access("suspended", 0)).status).toBe(200);
  expect((await send(owner, first, recipientId, "usual-times", randomUUID(), { expectedAccessVersion: 1 })).status).toBe(404);
  expect((await app.request(`${path(first)}/home`, { cookie: recipient })).status).toBe(404);
  expect((await access("active", 1)).status).toBe(200);
  expect((await send(owner, first, recipientId, "usual-times")).status).toBe(409);
  expect(await home(recipient, first)).not.toHaveProperty("reminders");
});

it("removes reminder records with the membership while preserving records in other communities", async () => {
  await app.register("removed-reminder-recipient@example.test");
  const member = join(first, "removed-reminder-recipient");
  const otherMember = join(second, "removed-reminder-recipient");
  const cookie = await app.signIn("removed-reminder-recipient@example.test");
  const key = randomUUID();
  expect((await send(owner, first, member, "usual-times", key)).status).toBe(204);
  expect((await dismiss(cookie, first, key)).status).toBe(204);
  expect((await send(owner, first, member, "profile-photo")).status).toBe(204);
  expect((await send(owner, second, otherMember, "profile-photo")).status).toBe(204);
  const elsewhere = () => app.db.select().from(memberReminder).where(eq(memberReminder.membershipId, otherMember)).all();
  const otherRecords = elsewhere();
  expect(otherRecords).toHaveLength(1);
  expect((await app.request(`${path(first)}/members/${member}`, {
    cookie: owner, method: "DELETE", json: { reason: "member-request", expectedAccessVersion: 0 },
  })).status).toBe(204);
  expect(app.db.select().from(memberReminder).where(eq(memberReminder.membershipId, member)).all()).toEqual([]);
  expect(elsewhere()).toEqual(otherRecords);
});
