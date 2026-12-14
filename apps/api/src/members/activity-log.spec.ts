import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeAll, expect, it } from "vitest";
import { activityPageSchema } from "#contracts/activity-log";
import { chatMessageSchema } from "#contracts/chat";
import { meetupWriteResultSchema } from "#contracts/meetup";
import { generatedInvitationSchema } from "#invitations/contracts";
import { purgeCommunityActivity, recordCommunityActivity } from "#platform/api";
import { communityActivity, membership } from "#platform/api/schema";
import { addMember, createCommunity, createPerson } from "../testing/community-world.js";
import type { Person } from "../testing/community-world.js";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";

let app: TestApp;
let owner: Person;
let member: Person;
let admin: Person;
let communityId: string;
let adminId: string;

function request(person: Person, path: string, json?: object, method = json ? "POST" : "GET", id = communityId) {
  return app.request(`/api/communities/${id}${path}`, {
    cookie: person.cookie, method, ...(json ? { json } : {}), headers: { "idempotency-key": randomUUID() },
  });
}

const read = (person = owner, search = {}, id = communityId) => request(person, "/admin/activity/search", search, "POST", id);
const changeRole = (role: string, expectedAccessVersion: number) => request(owner, `/members/${adminId}/role`, { role, expectedAccessVersion }, "PATCH");

beforeAll(async () => {
  app = await openTestApp();
  owner = await createPerson(app, "activity-owner@example.test");
  member = await createPerson(app, "activity-member@example.test");
  admin = await createPerson(app, "activity-admin@example.test");
  communityId = await createCommunity(app, owner, "Activity Community");
  adminId = addMember(app, communityId, admin, "Taylor");
});

afterAll(async () => app?.close());

it("records joins, name and photo changes, roles, access and moderation without exposing message or report content", async () => {
  const invited = await request(owner, "/invitations/generate", { email: "activity-member@example.test" });
  expect(invited.status).toBe(201);
  const link = new URL(generatedInvitationSchema.parse(await invited.json()).url);
  const accept = () => app.request(`/api${link.pathname}/accept`, {
    cookie: member.cookie, json: { displayName: "Zoë Finch", guidelines: "Be kind", guidelinesAccepted: true },
  });
  expect((await accept()).status).toBe(201);
  expect((await accept()).ok).toBe(false);
  const row = app.db.select().from(membership).where(eq(membership.accountId, member.accountId)).get();
  if (!row) throw new Error("Expected a new member");
  const memberId = row.id;
  app.db.update(membership).set({ displayName: "Zoë Harbor" }).where(eq(membership.id, memberId)).run();
  app.db.update(membership).set({ displayName: "Zoë Harbor" }).where(eq(membership.id, memberId)).run();

  const photo = await sharp({ create: { width: 360, height: 360, channels: 3, background: "blue" } }).png().toBuffer();
  const photoKey = randomUUID();
  const upload = () => app.request(`/api/communities/${communityId}/members/me/photo?x=0&y=0&size=1`, {
    cookie: member.cookie, method: "PUT", body: new Uint8Array(photo),
    headers: { "idempotency-key": photoKey, "content-type": "application/octet-stream" },
  });
  expect((await upload()).status).toBe(200);
  expect((await upload()).status).toBe(200);
  expect((await request(member, "/members/me/photo", undefined, "DELETE")).status).toBe(204);
  expect((await request(member, "/members/me/photo", undefined, "DELETE")).status).toBe(204);

  expect((await changeRole("admin", 0)).status).toBe(200);
  expect((await changeRole("admin", 1)).status).toBe(200);
  const access = (status: string, expectedAccessVersion: number) => request(admin, `/members/${memberId}/access`, { status, expectedAccessVersion }, "PATCH");
  expect((await access("suspended", 0)).status).toBe(200);
  expect((await access("suspended", 0)).status).toBe(409);
  expect((await access("active", 1)).status).toBe(200);

  for (const feed of ["community", "announcements"]) {
    const path = `/chat/${feed}/messages`;
    const sent = await request(admin, path, { body: "Message content stays private from the log" });
    expect(sent.status).toBe(201);
    const { id } = chatMessageSchema.parse(await sent.json());
    const removal = { expectedVersion: 1, operationKey: randomUUID(), reason: "Community guideline" };
    expect((await request(owner, `${path}/${id}`, removal, "DELETE")).status).toBe(200);
    expect((await request(owner, `${path}/${id}`, removal, "DELETE")).status).toBe(200);
  }

  const meetup = await request(member, "/meetups", {
    title: "Private meetup title", description: "", localStart: "2040-01-15T10:00", planningZone: "UTC",
    utcOffsetMinutes: 0, durationMinutes: 60, mode: "in-person", location: "Town square",
  });
  expect(meetup.status).toBe(201);
  const { id } = meetupWriteResultSchema.parse(await meetup.json());
  const cancelKey = randomUUID();
  const cancel = () => app.request(`/api/communities/${communityId}/meetups/${id}/cancel`, {
    cookie: admin.cookie, headers: { "idempotency-key": cancelKey }, json: { expectedVersion: 1 },
  });
  expect((await cancel()).ok).toBe(true);
  expect((await cancel()).ok).toBe(true);

  expect((await changeRole("member", 1)).status).toBe(200);
  const response = await read();
  expect(response.status).toBe(200);
  const page = activityPageSchema.parse(await response.json());
  expect(page).toMatchObject({ items: [
    { kind: "admin-revoked", actorName: "Organizer", subjectName: "Taylor" },
    { kind: "meetup-cancelled", actorName: "Taylor", subjectName: "Zoë Harbor", reason: null },
    { kind: "announcement-removed", actorName: "Organizer", subjectName: "Taylor", reason: "Community guideline" },
    { kind: "message-removed", actorName: "Organizer", subjectName: "Taylor", reason: "Community guideline" },
    { kind: "member-restored", actorName: "Taylor", subjectName: "Zoë Harbor" },
    { kind: "member-suspended", actorName: "Taylor", subjectName: "Zoë Harbor" },
    { kind: "admin-granted", actorName: "Organizer", subjectName: "Taylor" },
    { kind: "photo-changed", actorName: "Zoë Harbor", subjectName: "Zoë Harbor" },
    { kind: "photo-changed", actorName: "Zoë Harbor", subjectName: "Zoë Harbor" },
    { kind: "name-changed", actorName: "Zoë Harbor", subjectName: "Zoë Harbor", previousName: "Zoë Finch" },
    { kind: "member-joined", actorName: "Zoë Finch", subjectName: "Zoë Finch" },
    { kind: "member-joined", actorName: "Organizer", subjectName: "Organizer" },
  ], nextCursor: null });
  expect(JSON.stringify(page)).not.toContain("Message content stays private");
  expect(JSON.stringify(page)).not.toContain("Private meetup title");
  expect(JSON.stringify(page)).not.toContain(memberId);

  const search = async (name: string) => activityPageSchema.parse(await (await read(owner, { name })).json())
    .items.map(({ kind }) => kind);
  const expected = ["meetup-cancelled", "member-restored", "member-suspended", "photo-changed", "photo-changed", "name-changed", "member-joined"];
  expect(await search("  ZOË  FINCH ")).toEqual(expected);
  expect(await search("Zoë Harbor")).toEqual(expected);
  expect(await search("Zoë")).toEqual([]);
  expect(await search("Taylor elsewhere")).toEqual([]);
});

it("rechecks delegated activity access on every request without changing report access", async () => {
  const id = await createCommunity(app, owner, "Other Activity Community");
  const nominee = addMember(app, id, admin, "Taylor elsewhere");
  const outside = await createCommunity(app, owner, "Outside Activity Community");
  addMember(app, outside, admin, "Taylor outside");
  expect((await read(admin, {}, id)).status).toBe(404);
  expect((await request(owner, `/members/${nominee}/role`, { role: "admin", expectedAccessVersion: 0 }, "PATCH", id)).status).toBe(200);
  expect((await read(admin, {}, id)).status).toBe(200);
  expect((await read(admin, {}, outside)).status).toBe(404);
  const permission = (allowed: boolean) => request(owner, "/settings/admin-permissions", { permission: "activityLog", allowed, expectedAllowed: !allowed }, "PATCH", id);
  expect((await permission(false)).status).toBe(200);
  expect((await read(admin, { before: "1.1" }, id)).status).toBe(404);
  expect((await request(admin, "/chat/reports", undefined, "GET", id)).status).toBe(200);
  expect((await read(owner, {}, id)).status).toBe(200);
  expect((await permission(true)).status).toBe(200);
  expect((await read(admin, {}, id)).status).toBe(200);
  expect((await read(member, {}, id)).status).toBe(404);
  expect((await read(owner, { before: "invalid" }, id)).status).toBe(400);
  expect((await read(owner, { name: "Taylor" }, id)).status).toBe(200);
  expect(activityPageSchema.parse(await (await read(owner, { name: "Taylor" }, id)).json()).items).toEqual([]);
});

it("keeps overlapping writes and retries atomic when the activity insert fails", async () => {
  const id = await createCommunity(app, owner, "Activity Rollback");
  const target = addMember(app, id, member, "Taylor");
  const appoint = () => request(owner, `/members/${target}/role`, { role: "admin", expectedAccessVersion: 0 }, "PATCH", id);
  app.db.run(sql`CREATE TRIGGER block_activity_insert BEFORE INSERT ON community_activity
    WHEN NEW.kind = 'admin-granted' BEGIN SELECT RAISE(ABORT, 'activity test failure'); END`);
  try {
    expect((await appoint()).status).toBe(500);
    expect(app.db.select().from(membership).where(eq(membership.id, target)).get()).toMatchObject({ role: "member", accessVersion: 0 });
  } finally {
    app.db.run(sql`DROP TRIGGER block_activity_insert`);
  }
  const responses = await Promise.all([appoint(), appoint()]);
  expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
  expect(activityPageSchema.parse(await (await read(owner, { name: "Taylor" }, id)).json()).items).toHaveLength(1);
});

it("pages through timestamp ties and removes expired activity at the cutoff and on restart", async () => {
  const id = await createCommunity(app, owner, "Activity Retention");
  const subjectId = addMember(app, id, member, "Casey");
  const now = new Date();
  const prior = new Date(now.getTime() - 1_000);
  const cutoff = new Date(now.getTime() - 90 * 86_400_000);
  const event = { communityId: id, kind: "photo-changed", actorId: subjectId, subjectId } as const;
  app.db.transaction((tx) => {
    for (let index = 0; index < 51; index++) recordCommunityActivity(tx, event, prior);
    recordCommunityActivity(tx, event, cutoff);
    recordCommunityActivity(tx, event, new Date(cutoff.getTime() + 1));
  });
  expect(purgeCommunityActivity(app.db, now)).toBe(1);
  const remains = () => app.db.select().from(communityActivity).where(and(eq(communityActivity.communityId, id), eq(communityActivity.subjectId, subjectId))).all();
  expect(remains()).toHaveLength(52);
  app.db.transaction((tx) => recordCommunityActivity(tx, event, cutoff));
  // Read expiry still holds if cleanup ran late or a previous backup was restored.
  const first = activityPageSchema.parse(await (await read(owner, { name: "Casey" }, id)).json());
  expect(first.items).toHaveLength(50);
  expect(first.nextCursor).not.toBeNull();
  const newest = first.items[0]?.id;
  app.db.transaction((tx) => recordCommunityActivity(tx, event, new Date()));
  const second = activityPageSchema.parse(await (await read(owner, { name: "Casey", before: first.nextCursor }, id)).json());
  expect(second.items).toHaveLength(1);
  expect(second.nextCursor).toBeNull();
  const ids = [...first.items, ...second.items].map(({ id }) => Number(id));
  expect(ids).toEqual(Array.from({ length: 51 }, (_, index) => Number(newest) - index));
  await app.restart();
  expect(remains()).toHaveLength(52);
  expect(remains().every(({ createdAt }) => createdAt > cutoff)).toBe(true);
});
