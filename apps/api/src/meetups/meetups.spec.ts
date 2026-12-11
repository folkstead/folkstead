import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { meetupDetailSchema, meetupPageSchema, meetupWriteResultSchema } from "../../../../libs/contracts/src/meetup.js";
import { meetup, meetupMutation, meetupRsvp, membership, user } from "../db/schema.js";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";

let app: TestApp;
let owner: string;
let participant: string;
let outsider: string;
let communityId: string;
let secondId: string;
let participantId: string;
let secondParticipantId: string;
let accountId: string;

beforeAll(async () => {
  app = await openTestApp();
  await app.register("meetup-owner@example.test");
  await app.register("meetup-participant@example.test");
  await app.register("meetup-outsider@example.test");
  owner = await app.signIn("meetup-owner@example.test");
  participant = await app.signIn("meetup-participant@example.test");
  outsider = await app.signIn("meetup-outsider@example.test");
  async function createCommunity(name: string, displayName: string) {
    const response = await app.request("/api/communities", {
      cookie: owner, headers: { "idempotency-key": randomUUID() },
      json: { name, purpose: "Make plans", guidelines: "Be kind", displayName, theme: "grove" },
    });
    expect(response.status).toBe(201);
    return communitySchema.parse(await response.json()).id;
  }
  communityId = await createCommunity("Meetup community", "Local organizer");
  secondId = await createCommunity("Second meetup community", "Other organizer");
  const account = app.db.select({ id: user.id }).from(user).where(eq(user.email, "meetup-participant@example.test")).get();
  if (!account) throw new Error("Missing fixture account");
  accountId = account.id;
  participantId = randomUUID();
  secondParticipantId = randomUUID();
  app.db.insert(membership).values([
    { id: participantId, communityId, accountId, displayName: "Local participant", role: "member", createdAt: new Date() },
    { id: secondParticipantId, communityId: secondId, accountId, displayName: "Other participant", role: "member", createdAt: new Date() },
  ]).run();
});
afterAll(async () => app?.close());

const path = (id = communityId) => "/api/communities/" + id + "/meetups";
const schedule = {
  title: "Coffee meetup", description: "<script>plain text</script>",
  localStart: "2040-01-15T15:00", planningZone: "America/New_York", utcOffsetMinutes: -300,
  durationMinutes: 60, mode: "in-person", location: "Community room",
};
const hybrid = { ...schedule, mode: "hybrid", meetingUrl: "https://meet.example.test/room" };
const online = { ...hybrid, mode: "online", location: "" };
const reply = {
  proposalRevision: 1, expectedRsvpVersion: 0, answer: "yes", participationMode: null, shareAttendance: false,
};

function send(method: string, url: string, json: object, cookie = owner, key = randomUUID()) {
  return app.request(url, { method, json, cookie, headers: { "idempotency-key": key } });
}

async function propose(json: object = schedule, cookie = owner, scopedPath = path(), key = randomUUID()) {
  const response = await send("POST", scopedPath, json, cookie, key);
  expect(response.status).toBe(201);
  return scopedPath + "/" + meetupWriteResultSchema.parse(await response.json()).id;
}

async function details(url: string, cookie = owner) {
  const response = await app.request(url, { cookie });
  expect(response.status).toBe(200);
  return meetupDetailSchema.parse(await response.json());
}

it("creates a scoped meetup proposal and persists its UTC schedule", async () => {
  expect(await details(await propose())).toMatchObject({
    title: schedule.title, description: schedule.description, startAt: "2040-01-15T20:00:00.000Z",
    organizerDisplayName: "Local organizer", status: "proposed", version: 1, proposalRevision: 1,
    canRsvp: false, canConfirm: true, canJoin: false, awaitingReplyCount: 1,
  });
});

it("validates participation details, HTTPS links, missing wall times and explicit fold offsets", async () => {
  for (const invalid of [
    { ...schedule, location: "" }, { ...online, meetingUrl: "javascript:alert(1)" },
    { ...online, meetingUrl: "https://account:password@meet.example.test/room" }, { ...hybrid, location: "" },
    { ...schedule, planningZone: "America/Fictitious" }, { ...schedule, planningZone: "+01:00" },
    { ...schedule, localStart: "2040-02-30T09:00" }, { ...schedule, localStart: "2040-03-11T02:30" },
    { ...schedule, localStart: "2040-03-11T02:30", utcOffsetMinutes: -240 },
  ]) {
    expect((await send("POST", path(), invalid)).status).toBe(400);
  }

  const nyFold = { ...schedule, localStart: "2040-11-04T01:30" };
  expect((await send("POST", path(), { ...nyFold, utcOffsetMinutes: 0 })).status).toBe(400);
  expect((await details(await propose({ ...nyFold, utcOffsetMinutes: -240 }))).startAt).toBe("2040-11-04T05:30:00.000Z");
  expect((await details(await propose({ ...nyFold, utcOffsetMinutes: -300 }))).startAt).toBe("2040-11-04T06:30:00.000Z");

  const lordHowe = { ...schedule, localStart: "2040-04-01T01:45", planningZone: "Australia/Lord_Howe" };
  expect((await details(await propose({ ...lordHowe, utcOffsetMinutes: 660 }))).startAt).toBe("2040-03-31T14:45:00.000Z");
  expect((await details(await propose({ ...lordHowe, utcOffsetMinutes: 630 }))).startAt).toBe("2040-03-31T15:15:00.000Z");
});

it("allows active members to propose while limiting confirmation and schedule edits to the organizer", async () => {
  const url = await propose(online, participant);
  expect(await details(url)).toMatchObject({ canEdit: true, canReschedule: false, canConfirm: false, canCancel: true, canJoin: false });
  expect((await send("POST", url + "/confirm", { expectedVersion: 1 })).status).toBe(409);
  expect((await send("PATCH", url, { ...online, durationMinutes: 120, expectedVersion: 1 })).status).toBe(409);
  expect((await send("PATCH", url, { ...online, title: "Corrected", expectedVersion: 1 })).status).toBe(200);
  expect(await details(url, participant)).toMatchObject({ version: 2, proposalRevision: 1, canConfirm: true });
  expect((await send("POST", url + "/confirm", { expectedVersion: 2 }, participant)).status).toBe(200);
  expect(await details(url)).toMatchObject({ title: "Corrected", status: "confirmed", canJoin: true });
});

it("counts active replies and exposes only opt-in community-local attendance", async () => {
  const url = await propose(hybrid);
  expect((await send("PUT", url + "/rsvp", reply)).status).toBe(409);
  expect((await send("PUT", url + "/rsvp", reply, participant)).status).toBe(400);
  expect((await send("PUT", url + "/rsvp", { ...reply, participationMode: "online" }, participant)).status).toBe(200);
  expect(await details(url)).toMatchObject({ counts: { yes: 1, maybe: 0, no: 0 }, attendees: [], awaitingReplyCount: 0 });
  expect(await details(url, participant)).toMatchObject({
    ownRsvp: { answer: "yes", participationMode: "online", shareAttendance: false, version: 1 },
    awaitingReplyCount: null,
  });
  expect((await send("PUT", url + "/rsvp", {
    ...reply, expectedRsvpVersion: 1, answer: "maybe", participationMode: "in-person", shareAttendance: true,
  }, participant)).status).toBe(200);
  expect(await details(url)).toMatchObject({
    attendees: [{ displayName: "Local participant", answer: "maybe", participationMode: "in-person" }],
    counts: { yes: 0, maybe: 1, no: 0 },
  });

  const foreign = await propose(hybrid, owner, path(secondId));
  expect((await send("PUT", foreign + "/rsvp", { ...reply, participationMode: "online", shareAttendance: true }, participant)).status).toBe(200);
  expect((await details(foreign)).attendees).toEqual([{ displayName: "Other participant", answer: "yes", participationMode: "online" }]);

  try {
    for (const status of ["suspended", "revoked"] as const) {
      app.db.update(membership).set({ status }).where(eq(membership.id, participantId)).run();
      expect(await details(url)).toMatchObject({ counts: { yes: 0, maybe: 0, no: 0 }, attendees: [], awaitingReplyCount: 0 });
      expect((await app.request(url, { cookie: participant })).status).toBe(404);
      expect((await details(foreign)).counts.yes).toBe(1);
    }
    app.db.update(membership).set({ status: "active" }).where(eq(membership.id, participantId)).run();
    app.db.update(user).set({ status: "suspended" }).where(eq(user.id, accountId)).run();
    expect(await details(url)).toMatchObject({ counts: { yes: 0, maybe: 0, no: 0 }, attendees: [] });
    expect((await details(foreign)).counts.yes).toBe(0);
    expect((await app.request(url, { cookie: participant })).status).toBe(401);
  } finally {
    app.db.update(membership).set({ status: "active" }).where(eq(membership.id, participantId)).run();
    app.db.update(user).set({ status: "active" }).where(eq(user.id, accountId)).run();
  }

  expect((await send("PUT", url + "/rsvp", { ...reply, expectedRsvpVersion: 2, answer: "no" }, participant)).status).toBe(200);
  expect(await details(url)).toMatchObject({ counts: { yes: 0, maybe: 0, no: 1 }, attendees: [], awaitingReplyCount: 0 });
});

it("replays lost responses and prevents stale RSVP, confirmation and reschedule requests", async () => {
  const createKey = randomUUID();
  const url = await propose(schedule, owner, path(), createKey);
  const rsvpKey = randomUUID();
  const replies = await Promise.all([
    send("PUT", url + "/rsvp", reply, participant, rsvpKey),
    send("PUT", url + "/rsvp", reply, participant, rsvpKey),
  ]);
  expect(replies.map(({ status }) => status)).toEqual([200, 200]);
  expect(await details(url, participant)).toMatchObject({ ownRsvp: { version: 1, answer: "yes", participationMode: "in-person" } });
  expect((await send("PUT", url + "/rsvp", { ...reply, answer: "maybe" }, participant, rsvpKey)).status).toBe(409);
  expect((await send("PUT", url + "/rsvp", { ...reply, expectedRsvpVersion: 1, answer: null }, participant)).status).toBe(200);
  expect((await send("PUT", url + "/rsvp", reply, participant, rsvpKey)).status).toBe(200);
  expect((await send("PUT", url + "/rsvp", reply, participant)).status).toBe(409);
  expect(await details(url, participant)).toMatchObject({ counts: { yes: 0 }, ownRsvp: { version: 2, answer: null } });
  expect((await send("PUT", url + "/rsvp", { ...reply, expectedRsvpVersion: 2 }, participant)).status).toBe(200);

  const confirmKey = randomUUID();
  const confirm = () => send("POST", url + "/confirm", { expectedVersion: 1 }, owner, confirmKey);
  expect((await confirm()).status).toBe(200);
  expect((await confirm()).status).toBe(200);
  expect((await send("POST", url + "/cancel", { expectedVersion: 1 }, owner, confirmKey)).status).toBe(409);
  expect(await details(url)).toMatchObject({ status: "confirmed", counts: { yes: 1 }, version: 2, proposalRevision: 1 });
  expect((await send("PATCH", url, { ...schedule, expectedVersion: 2, description: "Corrected" })).status).toBe(200);
  expect(await details(url)).toMatchObject({ status: "confirmed", counts: { yes: 1 }, version: 3, proposalRevision: 1 });
  const edit = { ...schedule, expectedVersion: 3, durationMinutes: 90 };
  const editKey = randomUUID();
  const update = () => send("PATCH", url, edit, owner, editKey);
  expect((await update()).status).toBe(200);
  expect((await send("PUT", url + "/rsvp", { ...reply, proposalRevision: 2, answer: "maybe" }, participant)).status).toBe(200);
  expect((await update()).status).toBe(200);
  expect((await confirm()).status).toBe(200);
  expect((await send("PUT", url + "/rsvp", { ...reply, expectedRsvpVersion: 3 }, participant)).status).toBe(409);
  expect((await send("PATCH", url, { ...edit, title: "Changed payload" }, owner, editKey)).status).toBe(409);
  expect(await propose(schedule, owner, path(), createKey)).toBe(url);
  expect((await send("POST", path(), { ...schedule, title: "Changed create" }, owner, createKey)).status).toBe(409);
  expect(await propose(schedule, participant, path(), createKey)).not.toBe(url);
  const latest = await details(url);
  expect(latest).toMatchObject({ status: "proposed", counts: { yes: 0, maybe: 1 }, version: 4, proposalRevision: 2 });
  expect(app.db.select().from(meetupRsvp).where(eq(meetupRsvp.meetupId, latest.id)).all()).toEqual(expect.arrayContaining([
    expect.objectContaining({ proposalRevision: 1, answer: "yes" }),
    expect.objectContaining({ proposalRevision: 2, answer: "maybe" }),
  ]));
});

it("serializes RSVP against rescheduling and cancellation", async () => {
  const url = await propose();
  const [rescheduled, replying] = await Promise.all([
    send("PATCH", url, { ...schedule, expectedVersion: 1, durationMinutes: 90 }),
    send("PUT", url + "/rsvp", reply, participant),
  ]);
  expect(rescheduled.status).toBe(200);
  expect([200, 409]).toContain(replying.status);
  expect(await details(url)).toMatchObject({ proposalRevision: 2, counts: { yes: 0 } });

  const [cancelled, latestReply] = await Promise.all([
    send("POST", url + "/cancel", { expectedVersion: 2 }),
    send("PUT", url + "/rsvp", { ...reply, proposalRevision: 2 }, participant),
  ]);
  expect(cancelled.status).toBe(200);
  expect([200, 409]).toContain(latestReply.status);
  expect(await details(url, participant)).toMatchObject({
    status: "cancelled", canRsvp: false, canJoin: false, counts: { yes: latestReply.status === 200 ? 1 : 0 },
  });
  expect((await send("PUT", url + "/rsvp", { ...reply, proposalRevision: 2 }, participant)).status).toBe(409);
});

it("retains cancelled and past records and lets owners cancel an ongoing meetup after organizer revocation", async () => {
  const url = await propose(online, participant);
  const record = await details(url);
  expect((await send("POST", url + "/confirm", { expectedVersion: 1 }, participant)).status).toBe(200);
  app.db.update(meetup).set({ startAt: new Date(Date.now() - 5 * 60_000) }).where(eq(meetup.id, record.id)).run();
  const createKey = randomUUID();
  const second = await propose(online, participant, path(), createKey);
  try {
    app.db.update(membership).set({ status: "revoked" }).where(eq(membership.id, participantId)).run();
    expect((await app.request(url, { cookie: participant })).status).toBe(404);
    expect((await send("POST", path(), online, participant, createKey)).status).toBe(404);
    expect((await send("POST", second + "/confirm", { expectedVersion: 1 }, participant)).status).toBe(404);
    expect(await details(url)).toMatchObject({ organizerDisplayName: null, canCancel: true, canRsvp: false });
    expect((await send("POST", url + "/cancel", { expectedVersion: 2 })).status).toBe(200);
    expect(await details(url)).toMatchObject({ status: "cancelled", canJoin: false, canCancel: false, canEdit: false });
  } finally {
    app.db.update(membership).set({ status: "active" }).where(eq(membership.id, participantId)).run();
  }
  const old = await details(second);
  app.db.update(meetup).set({ startAt: new Date(Date.now() - 120 * 60_000) }).where(eq(meetup.id, old.id)).run();
  expect(await details(second, participant)).toMatchObject({ canConfirm: false, canCancel: false, canReschedule: false });
  expect((await send("POST", second + "/confirm", { expectedVersion: 1 }, participant)).status).toBe(409);
  expect((await send("PATCH", second, { ...online, expectedVersion: 1 }, participant)).status).toBe(409);
  const past = meetupPageSchema.parse(await (await app.request(path() + "?view=past", { cookie: owner })).json());
  expect(past.items).toEqual([expect.objectContaining({ id: old.id, status: "proposed" })]);
});

it("scopes detail, cursors and composite foreign keys regardless of actor membership elsewhere", async () => {
  const url = await propose();
  const local = await details(url);
  const foreign = path(secondId) + "/" + local.id;
  expect((await app.request(url, { cookie: outsider })).status).toBe(404);
  expect((await app.request(url)).status).toBe(401);
  expect((await app.request(foreign, { cookie: owner })).status).toBe(404);
  expect((await send("POST", foreign + "/cancel", { expectedVersion: 1 })).status).toBe(404);
  expect((await app.request(path(secondId) + "?cursor=" + local.id, { cookie: owner })).status).toBe(400);
  const row = app.db.select().from(meetup).where(eq(meetup.id, local.id)).get();
  if (!row) throw new Error("Missing fixture meetup");
  expect(() => app.db.insert(meetup).values({ ...row, id: randomUUID(), organizerId: secondParticipantId }).run()).toThrow(/FOREIGN KEY/);
  const response = {
    communityId, meetupId: row.id, memberId: secondParticipantId, proposalRevision: 1,
    answer: "yes" as const, participationMode: "in-person" as const, shareAttendance: false, version: 1,
  };
  expect(() => app.db.insert(meetupRsvp).values(response).run()).toThrow(/FOREIGN KEY/);
  expect(() => app.db.insert(meetupRsvp).values({ ...response, communityId: secondId }).run()).toThrow(/FOREIGN KEY/);
  expect(() => app.db.insert(meetupMutation).values({
    communityId, meetupId: row.id, memberId: secondParticipantId, operationKey: randomUUID(), fingerprint: "invalid fixture",
  }).run()).toThrow(/FOREIGN KEY/);
});

it("bounds upcoming pages and includes future cancellations with stable timestamp ties", async () => {
  const url = await propose(schedule, owner, path(secondId));
  const record = await details(url);
  expect((await send("POST", url + "/cancel", { expectedVersion: 1 })).status).toBe(200);
  const row = app.db.select().from(meetup).where(and(eq(meetup.id, record.id), eq(meetup.communityId, secondId))).get();
  if (!row) throw new Error("Missing fixture meetup");
  const seeded = Array.from({ length: 25 }, () => ({
    ...row, id: randomUUID(), createOperationKey: randomUUID(), status: "proposed" as const,
  }));
  app.db.insert(meetup).values(seeded).run();
  async function page(cursor?: string) {
    const response = await app.request(path(secondId) + (cursor ? "?cursor=" + cursor : ""), { cookie: owner });
    expect(response.status).toBe(200);
    return meetupPageSchema.parse(await response.json());
  }
  const first = await page();
  expect(first.items).toHaveLength(20);
  if (!first.nextCursor) throw new Error("Expected a next page");
  const second = await page(first.nextCursor);
  expect(second.nextCursor).toBeNull();
  const items = [...first.items, ...second.items];
  expect(new Set(items.map(({ id }) => id)).size).toBe(items.length);
  expect(items.find(({ id }) => id === record.id)?.status).toBe("cancelled");
  expect(items.map(({ id }) => id)).toEqual(expect.arrayContaining(seeded.map(({ id }) => id)));
});

it("projects private current replies and full-community upcoming priorities independently of cursors", async () => {
  const created = await app.request("/api/communities", {
    cookie: owner, headers: { "idempotency-key": randomUUID() },
    json: { name: "Priority meetups", purpose: "Make plans", guidelines: "Be kind", displayName: "Priority organizer", theme: "grove" },
  });
  const scopedId = communitySchema.parse(await created.json()).id;
  const memberId = randomUUID();
  app.db.insert(membership).values({ id: memberId, communityId: scopedId, accountId, displayName: "Priority member", role: "member", createdAt: new Date() }).run();
  const scopedPath = path(scopedId);
  const url = await propose(schedule, owner, scopedPath);
  const original = await details(url);
  const row = app.db.select().from(meetup).where(eq(meetup.id, original.id)).get();
  if (!row) throw new Error("Missing priority fixture");
  app.db.delete(meetup).where(eq(meetup.id, row.id)).run();
  const future = Date.now() + 86_400_000;
  const proposals = Array.from({ length: 23 }, (_, index) => ({
    ...row, id: randomUUID(), createOperationKey: randomUUID(), startAt: new Date(future + index * 60_000),
  }));
  const confirmed = { ...row, id: randomUUID(), createOperationKey: randomUUID(), startAt: new Date(future + 30 * 60_000), status: "confirmed" as const };
  const ongoing = { ...row, id: randomUUID(), createOperationKey: randomUUID(), startAt: new Date(Date.now() - 60_000) };
  const excluded = [
    ongoing,
    { ...row, id: randomUUID(), createOperationKey: randomUUID(), startAt: new Date(Date.now() - 120 * 60_000) },
    { ...row, id: randomUUID(), createOperationKey: randomUUID(), startAt: new Date(future - 60_000), status: "cancelled" as const },
    { ...row, id: randomUUID(), createOperationKey: randomUUID(), startAt: new Date(future - 120_000), organizerId: memberId },
    { ...confirmed, id: randomUUID(), createOperationKey: randomUUID(), startAt: new Date(Date.now() - 60_000) },
  ];
  app.db.insert(meetup).values([...proposals, confirmed, ...excluded]).run();
  async function list(cookie = participant, query = "") {
    const response = await app.request(scopedPath + query, { cookie });
    expect(response.status).toBe(200);
    const body: unknown = await response.json();
    expect(body).toHaveProperty("needsReply");
    for (const field of ["attendees", "counts", "ownRsvp", "participationMode", "shareAttendance"]) {
      expect(body).not.toHaveProperty("items.0." + field);
      expect(body).not.toHaveProperty("needsReply.0." + field);
      expect(body).not.toHaveProperty("nextConfirmed." + field);
    }
    return meetupPageSchema.parse(body);
  }
  const first = await list();
  expect(first.nextConfirmed?.id).toBe(confirmed.id);
  expect(first.items.map(({ id }) => id)).not.toContain(confirmed.id);
  expect(first.items.map(({ id }) => id)).toContain(ongoing.id);
  expect(first.needsReply.map(({ id }) => id)).toEqual(proposals.slice(0, 3).map(({ id }) => id));
  const target = first.needsReply[0];
  if (!target || !first.nextCursor) throw new Error("Missing priority or cursor");
  const next = await list(participant, "?cursor=" + first.nextCursor);
  expect(next.needsReply).toEqual(first.needsReply);
  expect(next.nextConfirmed).toEqual(first.nextConfirmed);
  expect([...first.items, ...next.items].map(({ id }) => id)).toEqual(expect.arrayContaining(proposals.map(({ id }) => id)));
  for (const [index, answer] of ["yes", "maybe", "no", null].entries()) {
    expect((await send("PUT", scopedPath + "/" + target.id + "/rsvp", { ...reply, answer, expectedRsvpVersion: index }, participant)).status).toBe(200);
    const current = await list();
    expect(current.items.find(({ id }) => id === target.id)?.ownAnswer).toBe(answer);
    expect(current.needsReply.some(({ id }) => id === target.id)).toBe(answer === null);
    expect((await list(owner)).items.find(({ id }) => id === target.id)?.ownAnswer).toBeNull();
  }
  expect((await send("PUT", scopedPath + "/" + target.id + "/rsvp", { ...reply, answer: "no", expectedRsvpVersion: 4 }, participant)).status).toBe(200);
  const current = await details(scopedPath + "/" + target.id);
  expect((await send("PATCH", scopedPath + "/" + target.id, { ...schedule, localStart: target.startAt.slice(0, 16), planningZone: "UTC", utcOffsetMinutes: 0, durationMinutes: 90, expectedVersion: current.version })).status).toBe(200);
  expect((await list()).needsReply.map(({ id }) => id)).toContain(target.id);
  expect((await list()).items.find(({ id }) => id === target.id)?.ownAnswer).toBeNull();
  app.db.update(meetup).set({ startAt: new Date(Date.now() - 120 * 60_000) }).where(eq(meetup.id, confirmed.id)).run();
  app.db.insert(meetupRsvp).values({ communityId: scopedId, meetupId: confirmed.id, memberId, proposalRevision: 1, answer: "no", version: 1, shareAttendance: false }).run();
  const past = await list(participant, "?view=past");
  expect(past).toMatchObject({ nextConfirmed: null, needsReply: [] });
  expect(past.items.find(({ id }) => id === confirmed.id)?.ownAnswer).toBe("no");
  const foreign = meetupPageSchema.parse(await (await app.request(path(secondId), { cookie: participant })).json());
  expect(foreign.items.map(({ id }) => id)).not.toContain(target.id);
  expect(foreign.needsReply.map(({ id }) => id)).not.toContain(target.id);
  expect((await app.request(scopedPath, { cookie: outsider })).status).toBe(404);
});
