import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { meetupDetailSchema, meetupPageSchema, meetupPrioritiesSchema, meetupWriteResultSchema } from "#contracts/meetup";
import { areaSourcesFrom, CommunitiesModule } from "#communities/api";
import { communityHomeSchema } from "#communities/contracts";
import { memberExtensions } from "#platform/api";
import { openFeatureTestApp } from "#platform/api-testing";
import type { FeatureTestApp } from "#platform/api-testing";
import { membership, user } from "#platform/api/schema";
import { MeetupsAreaSource } from "./meetups-area-source.js";
import { MeetupsModule } from "./meetups.module.js";
import { quietMeetupChat } from "./quiet-meetup-chat.js";
import { meetup, meetupChangeNotice, meetupMutation, meetupRsvp, meetupSeries } from "./schema.js";

let app: FeatureTestApp;
let owner: string;
let participant: string;
let outsider: string;
let communityId: string;
let secondId: string;
let participantId: string;
let secondParticipantId: string;
let accountId: string;
let ownerAccountId: string;

function createCommunity(name: string, displayName: string) {
  return app.createCommunity(ownerAccountId, name, displayName);
}

beforeAll(async () => {
  app = await openFeatureTestApp((db, auth) => {
    const meetups = MeetupsModule.register(db, auth, quietMeetupChat(), memberExtensions());
    return [meetups, CommunitiesModule.register(db, auth, tmpdir(), areaSourcesFrom([meetups], [MeetupsAreaSource]))];
  });
  ownerAccountId = app.register("meetup-owner@example.test");
  accountId = app.register("meetup-participant@example.test");
  app.register("meetup-outsider@example.test");
  owner = app.signIn("meetup-owner@example.test");
  participant = app.signIn("meetup-participant@example.test");
  outsider = app.signIn("meetup-outsider@example.test");
  communityId = createCommunity("Meetup community", "Local organizer");
  secondId = createCommunity("Second meetup community", "Other organizer");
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
  proposalRevision: 1, expectedRsvpVersion: 0, answer: "yes", participationMode: null, declineReason: null,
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

it("counts an explicit organizer reply only on a series date", async () => {
  const url = await propose();
  const { id, canRsvp } = await details(url);
  expect(canRsvp).toBe(false);
  expect((await send("PUT", url + "/rsvp", reply)).status).toBe(409);
  const row = app.db.select({ organizerId: meetup.organizerId }).from(meetup).where(eq(meetup.id, id)).get();
  if (!row) throw new Error("Expected the saved proposal");
  const seriesId = randomUUID();
  app.db.insert(meetupSeries).values({ id: seriesId, communityId, organizerId: row.organizerId, planningZone: schedule.planningZone }).run();
  app.db.update(meetup).set({ seriesId, seriesOrdinal: 0 }).where(eq(meetup.id, id)).run();
  const before = await details(url);
  expect(before.canRsvp).toBe(true);
  expect(before.ownRsvp.answer).toBeNull();
  expect((await send("PUT", url + "/rsvp", reply)).status).toBe(200);
  expect(await details(url)).toMatchObject({
    ownRsvp: { answer: "yes", version: 1 },
    counts: { yes: 1, maybe: 0, no: 0 },
    awaitingReplyCount: (before.awaitingReplyCount ?? 0) - 1,
  });
});

it("delivers the latest material update to private RSVP recipients and dismisses only that version", async () => {
  const url = await propose(hybrid);
  const { id } = await details(url);
  const read = async (cookie = participant, list = path()) => {
    const response = await app.request(list, { cookie });
    expect(response.status).toBe(200);
    const body: unknown = await response.json();
    return body;
  };
  const dismiss = (version: number, cookie = participant, target = url) => app.request(target + "/change-notice/dismiss", {
    method: "PUT", json: { version }, cookie,
  });
  expect((await send("PUT", url + "/rsvp", { ...reply, participationMode: "online" }, participant)).status).toBe(200);
  const rescheduled = { ...hybrid, localStart: "2040-01-15T16:00", location: "New room", meetingUrl: "https://meet.example.test/new" };
  const firstKey = randomUUID();
  const first = () => send("PATCH", url, { ...rescheduled, expectedVersion: 1 }, owner, firstKey);
  expect((await first()).status).toBe(200);
  const firstNotice = {
    meetupId: id, title: schedule.title, version: 2, needsReply: true,
    change: { kind: "updated", fields: ["start", "location", "meeting-link"], previousTime: { startAt: "2040-01-15T20:00:00.000Z", planningZone: "America/New_York" } },
    currentTime: { startAt: "2040-01-15T21:00:00.000Z", planningZone: "America/New_York" },
  };
  expect(await read()).toMatchObject({ changeNotices: [firstNotice] });
  expect(meetupPageSchema.parse(await read()).changeNotices).toEqual([firstNotice]);
  expect(await read(participant, url)).toMatchObject({ ownChangeNotice: {
    change: firstNotice.change, currentTime: firstNotice.currentTime, needsReply: true,
  } });
  expect(await read(owner, url)).not.toHaveProperty("ownChangeNotice");
  expect((await app.request(path(secondId) + "/" + id, { cookie: participant })).status).toBe(404);
  const stored = JSON.stringify(app.db.select({ change: meetupChangeNotice.change }).from(meetupChangeNotice).where(eq(meetupChangeNotice.meetupId, id)).all());
  for (const sensitiveValue of [hybrid.location, hybrid.meetingUrl, rescheduled.location, rescheduled.meetingUrl]) {
    expect(stored).not.toContain(sensitiveValue);
  }
  expect(await read(owner)).toMatchObject({ changeNotices: [] });
  expect(await read(participant, path(secondId))).toMatchObject({ changeNotices: [] });
  expect(await read(participant, path() + "?view=past")).toMatchObject({ changeNotices: [] });
  expect((await dismiss(2, participant, path(secondId) + "/" + id)).status).toBe(204);
  expect(await read()).toMatchObject({ changeNotices: [firstNotice] });

  const corrected = { ...rescheduled, title: "Updated title", description: "Corrected description" };
  expect((await send("PATCH", url, { ...corrected, expectedVersion: 2 })).status).toBe(200);
  expect(await read()).toMatchObject({ changeNotices: [{ ...firstNotice, title: corrected.title }] });
  const second = { ...corrected, durationMinutes: 90, planningZone: "UTC", localStart: "2040-01-15T21:00", utcOffsetMinutes: 0, mode: "online", location: "" };
  expect((await send("PATCH", url, { ...second, expectedVersion: 3 })).status).toBe(200);
  const secondNotice = {
    meetupId: id, title: corrected.title, version: 4, needsReply: true,
    change: { kind: "updated", fields: ["planning-zone", "duration", "participation", "location"], previousTime: { startAt: "2040-01-15T21:00:00.000Z", planningZone: "America/New_York" }, previousDurationMinutes: 60 },
    currentTime: { startAt: "2040-01-15T21:00:00.000Z", planningZone: "UTC" },
    currentDurationMinutes: 90,
  };
  expect(await read()).toMatchObject({ changeNotices: [secondNotice] });
  expect(await read(participant, url)).toHaveProperty("ownChangeNotice", {
    change: secondNotice.change, currentTime: secondNotice.currentTime, currentDurationMinutes: secondNotice.currentDurationMinutes, needsReply: true,
  });
  expect((await dismiss(2)).status).toBe(204);
  expect((await first()).status).toBe(200);
  expect((await send("PATCH", url, { ...rescheduled, expectedVersion: 1 })).status).toBe(409);
  expect(await read()).toMatchObject({ changeNotices: [secondNotice] });

  const cancelKey = randomUUID();
  const cancel = () => send("POST", url + "/cancel", { expectedVersion: 4 }, owner, cancelKey);
  expect((await cancel()).status).toBe(200);
  expect(await read()).toMatchObject({ changeNotices: [{ meetupId: id, version: 5, needsReply: false, change: { kind: "cancelled" }, currentTime: null }] });
  expect(await read(participant, url)).toHaveProperty("ownChangeNotice", {
    needsReply: false, change: { kind: "cancelled" }, currentTime: null,
  });
  expect((await dismiss(4)).status).toBe(204);
  expect((await dismiss(0)).status).toBe(400);
  expect((await dismiss(5)).status).toBe(204);
  expect((await dismiss(5)).status).toBe(204);
  expect((await cancel()).status).toBe(200);
  expect(await read()).toMatchObject({ changeNotices: [] });
  expect(await read(participant, url)).not.toHaveProperty("ownChangeNotice");
});

it("shows the previous and current length of a meetup when only its duration changes", async () => {
  const url = await propose(schedule, owner, path(secondId));
  const { id } = await details(url);
  expect((await send("PUT", url + "/rsvp", reply, participant)).status).toBe(200);
  expect((await send("PATCH", url, { ...schedule, durationMinutes: 90, expectedVersion: 1 })).status).toBe(200);
  const response = await app.request(path(secondId), { cookie: participant });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ changeNotices: [expect.objectContaining({
    meetupId: id, currentTime: null, currentDurationMinutes: 90,
    change: { kind: "updated", fields: ["duration"], previousTime: null, previousDurationMinutes: 60 },
  })] });
  expect((await app.request(url + "/change-notice/dismiss", { method: "PUT", cookie: participant, json: { version: 2 } })).status).toBe(204);
});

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
  const ownerView = await details(url);
  expect(ownerView).toMatchObject({ canEdit: true, canReschedule: false, canConfirm: false, canCancel: true, canJoin: false });
  expect(ownerView).not.toHaveProperty("viewerIsOrganizer");
  expect(await details(url, participant)).toMatchObject({ viewerIsOrganizer: true });
  expect((await send("POST", url + "/confirm", { expectedVersion: 1 })).status).toBe(409);
  expect((await send("PATCH", url, { ...online, durationMinutes: 120, expectedVersion: 1 })).status).toBe(409);
  expect((await send("PATCH", url, { ...online, title: "Corrected", expectedVersion: 1 })).status).toBe(200);
  expect(await details(url, participant)).toMatchObject({ version: 2, proposalRevision: 1, canConfirm: true });
  expect((await send("POST", url + "/confirm", { expectedVersion: 2 }, participant)).status).toBe(200);
  expect(await details(url)).toMatchObject({ title: "Corrected", status: "confirmed", canJoin: true });
});

it("counts active replies and lists attendance by default and keeps it community-local", async () => {
  const url = await propose(hybrid);
  expect(await details(url, participant)).not.toHaveProperty("viewerIsOrganizer");
  expect((await send("PUT", url + "/rsvp", reply)).status).toBe(409);
  expect((await send("PUT", url + "/rsvp", reply, participant)).status).toBe(400);
  expect((await send("PUT", url + "/rsvp", { ...reply, participationMode: "online" }, participant)).status).toBe(200);
  expect(await details(url)).toMatchObject({ counts: { yes: 1, maybe: 0, no: 0 }, attendees: [{ displayName: "Local participant", answer: "yes", participationMode: "online" }], awaitingReplyCount: 0 });
  expect(await details(url, participant)).toMatchObject({
    ownAttendanceShown: true,
    ownRsvp: { answer: "yes", participationMode: "online", declineReason: null, version: 1 },
    awaitingReplyCount: null,
  });
  expect((await send("PUT", url + "/rsvp", {
    ...reply, expectedRsvpVersion: 1, answer: "maybe", participationMode: "in-person",
  }, participant)).status).toBe(200);
  expect(await details(url)).toMatchObject({
    attendees: [{ displayName: "Local participant", answer: "maybe", participationMode: "in-person" }],
    counts: { yes: 0, maybe: 1, no: 0 },
  });

  const foreign = await propose(hybrid, owner, path(secondId));
  expect((await send("PUT", foreign + "/rsvp", { ...reply, participationMode: "online" }, participant)).status).toBe(200);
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

it("creates a fresh proposal after a completed meetup and leaves the completed one unchanged", async () => {
  const sourceUrl = await propose(hybrid);
  const source = await details(sourceUrl);
  expect((await send("POST", sourceUrl + "/confirm", { expectedVersion: 1 })).status).toBe(200);
  expect((await send("PUT", sourceUrl + "/rsvp", { ...reply, participationMode: "online" }, participant)).status).toBe(200);
  app.db.update(meetup).set({ startAt: new Date(Date.now() - 120 * 60_000) }).where(eq(meetup.id, source.id)).run();
  const before = await details(sourceUrl, participant);
  expect(before).toMatchObject({ status: "confirmed", counts: { yes: 1, maybe: 0, no: 0 } });
  const next = await details(await propose({
    ...hybrid, title: before.title, description: before.description, durationMinutes: before.durationMinutes,
    mode: before.mode, localStart: "2040-02-15T15:00", location: "New room",
    meetingUrl: "https://meet.example.test/new-room",
  }, participant));
  expect(next).toMatchObject({
    status: "proposed", version: 1, organizerDisplayName: "Local participant",
    counts: { yes: 0, maybe: 0, no: 0 }, attendees: [], location: "New room", meetingUrl: "https://meet.example.test/new-room",
  });
  expect(next.id).not.toBe(source.id);
  expect(await details(sourceUrl, participant)).toEqual(before);
  expect((await app.request(path(secondId) + "/" + source.id, { cookie: owner })).status).toBe(404);
});

it("gives only an editor the saved start as the planning zone reads it, across a clock change and in the repeated hour", async () => {
  // New York clocks fall back on November 4, 2040, so 01:30 happens twice that day.
  const cases = [
    { localStart: "2040-07-15T15:00", utcOffsetMinutes: -240 },
    { localStart: "2040-11-04T01:30", utcOffsetMinutes: -240 },
    { localStart: "2040-11-04T01:30", utcOffsetMinutes: -300 },
  ];
  let url = "";
  for (const planningStart of cases) {
    url = await propose({ ...schedule, ...planningStart });
    expect((await details(url)).planningStart).toEqual(planningStart);
  }
  expect((await details(url, participant)).planningStart).toBeUndefined();
  expect((await send("POST", url + "/cancel", { expectedVersion: 1 })).status).toBe(200);
  expect((await details(url)).planningStart).toBeUndefined();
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
    answer: "yes" as const, participationMode: "in-person" as const, version: 1,
  };
  expect(() => app.db.insert(meetupRsvp).values(response).run()).toThrow(/FOREIGN KEY/);
  expect(() => app.db.insert(meetupRsvp).values({ ...response, communityId: secondId }).run()).toThrow(/FOREIGN KEY/);
  expect(() => app.db.insert(meetupMutation).values({
    communityId, meetupId: row.id, memberId: secondParticipantId, operationKey: randomUUID(), fingerprint: "invalid fixture",
  }).run()).toThrow(/FOREIGN KEY/);
  const notice = { communityId, meetupId: row.id, memberId: secondParticipantId, version: 2, change: { kind: "cancelled" }, changedAt: new Date() };
  expect(() => app.db.insert(meetupChangeNotice).values(notice).run()).toThrow(/FOREIGN KEY/);
  expect(() => app.db.insert(meetupChangeNotice).values({ ...notice, communityId: secondId }).run()).toThrow(/FOREIGN KEY/);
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
  const scopedId = createCommunity("Priority meetups", "Priority organizer");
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
  const confirmed = {
    ...row, id: "00000000-0000-4000-8000-000000000001", createOperationKey: randomUUID(),
    startAt: new Date(future + 30 * 60_000), status: "confirmed" as const,
  };
  const tiedConfirmed = { ...confirmed, id: "00000000-0000-4000-8000-000000000002", createOperationKey: randomUUID() };
  const ongoing = { ...row, id: randomUUID(), createOperationKey: randomUUID(), startAt: new Date(Date.now() - 60_000) };
  const excluded = [
    ongoing,
    { ...row, id: randomUUID(), createOperationKey: randomUUID(), startAt: new Date(Date.now() - 120 * 60_000) },
    { ...row, id: randomUUID(), createOperationKey: randomUUID(), startAt: new Date(future - 60_000), status: "cancelled" as const },
    { ...row, id: randomUUID(), createOperationKey: randomUUID(), startAt: new Date(future - 120_000), organizerId: memberId },
    { ...confirmed, id: randomUUID(), createOperationKey: randomUUID(), startAt: new Date(Date.now() - 60_000) },
  ];
  app.db.insert(meetup).values([...proposals, tiedConfirmed, confirmed, ...excluded]).run();
  async function list(cookie = participant, query = "") {
    const response = await app.request(scopedPath + query, { cookie });
    expect(response.status).toBe(200);
    const body: unknown = await response.json();
    expect(body).toHaveProperty("needsReply");
    for (const field of ["attendees", "counts", "ownRsvp", "participationMode", "ownAttendanceShown", "declineReason", "declineReasons"]) {
      expect(body).not.toHaveProperty("items.0." + field);
      if (!["ownRsvp", "ownAttendanceShown"].includes(field)) expect(body).not.toHaveProperty("needsReply.0." + field);
      expect(body).not.toHaveProperty("nextConfirmed." + field);
    }
    return meetupPageSchema.parse(body);
  }
  const first = await list();
  expect(first.nextConfirmed?.id).toBe(confirmed.id);
  expect(first.needsReplyTotal).toBe(proposals.length);
  expect(first.needsReply[0]).toMatchObject({ proposalRevision: 1, ownRsvp: { answer: null, version: 0 } });
  expect(typeof first.needsReply[0]?.ownAttendanceShown).toBe("boolean");
  expect(first.items.map(({ id }) => id)).not.toContain(confirmed.id);
  expect(first.items.map(({ id }) => id)).toContain(ongoing.id);
  expect(first.needsReply.map(({ id }) => id)).toEqual(proposals.slice(0, 3).map(({ id }) => id));
  async function priorities() {
    const result = await app.request(scopedPath.replace(/\/meetups$/, "/home"), { cookie: participant });
    expect(result.status).toBe(200);
    const entry = communityHomeSchema.parse(await result.json()).areas.find(({ id }) => id === "meetups");
    expect(entry).toBeDefined();
    return meetupPrioritiesSchema.parse(entry?.data);
  }
  const initialPriorities = await priorities();
  expect(initialPriorities.nextConfirmed?.id).toBe(confirmed.id);
  expect(initialPriorities.needsReply.map(({ id }) => id)).toEqual(first.needsReply.map(({ id }) => id));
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
    expect((await priorities()).needsReply.some(({ id }) => id === target.id)).toBe(answer === null);
    expect((await list(owner)).items.find(({ id }) => id === target.id)?.ownAnswer).toBeNull();
  }
  expect((await send("PUT", scopedPath + "/" + target.id + "/rsvp", { ...reply, answer: "no", expectedRsvpVersion: 4 }, participant)).status).toBe(200);
  const current = await details(scopedPath + "/" + target.id);
  expect((await send("PATCH", scopedPath + "/" + target.id, { ...schedule, localStart: target.startAt.slice(0, 16), planningZone: "UTC", utcOffsetMinutes: 0, durationMinutes: 90, expectedVersion: current.version })).status).toBe(200);
  expect((await list()).needsReply.map(({ id }) => id)).toContain(target.id);
  expect((await priorities()).needsReply.map(({ id }) => id)).toContain(target.id);
  expect((await list()).items.find(({ id }) => id === target.id)?.ownAnswer).toBeNull();
  app.db.update(meetup).set({ startAt: new Date(Date.now() - 120 * 60_000) }).where(eq(meetup.id, confirmed.id)).run();
  app.db.insert(meetupRsvp).values({ communityId: scopedId, meetupId: confirmed.id, memberId, proposalRevision: 1, answer: "no", version: 1 }).run();
  const past = await list(participant, "?view=past");
  expect(past).toMatchObject({ nextConfirmed: null, needsReply: [] });
  expect(past.items.find(({ id }) => id === confirmed.id)?.ownAnswer).toBe("no");
  const foreign = meetupPageSchema.parse(await (await app.request(path(secondId), { cookie: participant })).json());
  expect(foreign.items.map(({ id }) => id)).not.toContain(target.id);
  expect(foreign.needsReply.map(({ id }) => id)).not.toContain(target.id);
  expect((await app.request(scopedPath, { cookie: outsider })).status).toBe(404);
});

it("keeps notices private through dismissal, membership suspension, expiry and a past cancellation", async () => {
  const scopedId = createCommunity("Meetup notice recipients", "Notice organizer");
  const scopedPath = path(scopedId);
  const otherAccount = app.db.select({ id: user.id }).from(user).where(eq(user.email, "meetup-outsider@example.test")).get();
  if (!otherAccount) throw new Error("Missing fixture account");
  const otherMemberId = randomUUID();
  app.db.insert(membership).values([
    { id: randomUUID(), communityId: scopedId, accountId, displayName: "Notice recipient", role: "member", createdAt: new Date() },
    { id: otherMemberId, communityId: scopedId, accountId: otherAccount.id, displayName: "Another member", role: "member", createdAt: new Date() },
  ]).run();
  const expiredUrl = await propose(schedule, owner, scopedPath);
  const expiredId = (await details(expiredUrl)).id;
  const earlier = app.db.select().from(meetup).where(eq(meetup.id, expiredId)).get();
  if (!earlier) throw new Error("Expected fixture template");
  app.db.insert(meetup).values(Array.from({ length: 21 }, () => ({ ...earlier, id: randomUUID(), createOperationKey: randomUUID() }))).run();
  const url = await propose({ ...schedule, localStart: "2041-01-15T15:00" }, owner, scopedPath);
  const id = (await details(url)).id;
  const update = { ...schedule, localStart: "2041-01-15T15:00", durationMinutes: 90 };
  const response = (cookie: string, query = "") => app.request(scopedPath + query, { cookie });
  async function list(cookie: string, query = "") {
    const result = await response(cookie, query);
    expect(result.status).toBe(200);
    return meetupPageSchema.parse(await result.json());
  }
  function dismiss(cookie: string, version: number) {
    return app.request(url + "/change-notice/dismiss", { method: "PUT", cookie, json: { version } });
  }

  expect((await send("PUT", expiredUrl + "/rsvp", reply, participant)).status).toBe(200);
  expect((await send("PUT", expiredUrl + "/rsvp", { ...reply, answer: "no" }, outsider)).status).toBe(200);
  expect((await send("PATCH", expiredUrl, { ...schedule, durationMinutes: 90, expectedVersion: 1 })).status).toBe(200);
  expect((await list(outsider)).changeNotices).toEqual([]);
  expect((await list(participant)).changeNotices).toEqual(expect.arrayContaining([expect.objectContaining({ meetupId: expiredId })]));
  app.db.update(meetupChangeNotice).set({ changedAt: new Date(Date.now() - 30 * 24 * 60 * 60_000) })
    .where(eq(meetupChangeNotice.meetupId, expiredId)).run();
  expect((await details(expiredUrl, participant)).ownChangeNotice).toBeUndefined();
  expect((await send("POST", expiredUrl + "/cancel", { expectedVersion: 2 })).status).toBe(200);
  expect((await list(participant)).changeNotices.some(({ meetupId }) => meetupId === expiredId)).toBe(false);

  expect((await send("PUT", url + "/rsvp", reply, participant)).status).toBe(200);
  expect((await send("PUT", url + "/rsvp", { ...reply, answer: "maybe" }, outsider)).status).toBe(200);
  expect((await send("PATCH", url, { ...update, expectedVersion: 1 })).status).toBe(200);
  const first = await list(participant);
  expect(first.items.some(({ id: itemId }) => itemId === id)).toBe(false);
  expect(first.changeNotices).toEqual([expect.objectContaining({ meetupId: id, version: 2, needsReply: true })]);
  if (!first.nextCursor) throw new Error("Expected a next page");
  expect((await list(participant, "?cursor=" + first.nextCursor)).changeNotices).toEqual(first.changeNotices);
  expect((await dismiss(participant, 2)).status).toBe(204);
  expect((await list(participant)).changeNotices).toEqual([]);
  expect((await list(outsider)).changeNotices).toEqual(first.changeNotices);

  app.db.update(user).set({ status: "suspended" }).where(eq(user.id, otherAccount.id)).run();
  expect((await response(outsider)).status).toBe(401);
  expect((await dismiss(outsider, 2)).status).toBe(401);
  app.db.update(user).set({ status: "active" }).where(eq(user.id, otherAccount.id)).run();
  app.db.update(membership).set({ status: "suspended" }).where(eq(membership.id, otherMemberId)).run();
  expect((await response(outsider)).status).toBe(404);
  expect((await dismiss(outsider, 2)).status).toBe(404);
  expect((await send("POST", url + "/cancel", { expectedVersion: 2 })).status).toBe(200);
  app.db.update(meetup).set({ startAt: new Date("2000-01-01T00:00:00.000Z") }).where(eq(meetup.id, id)).run();
  app.db.update(membership).set({ status: "active" }).where(eq(membership.id, otherMemberId)).run();
  const restored = await list(outsider);
  expect(restored.items.some(({ id: itemId }) => itemId === id)).toBe(false);
  expect(restored.changeNotices).toEqual([{
    meetupId: id, title: schedule.title, version: 3, needsReply: false, change: { kind: "cancelled" }, currentTime: null,
  }]);
  expect((await list(participant)).changeNotices).toEqual([]);
  expect((await list(outsider, "?view=past")).changeNotices).toEqual([]);
  app.db.update(membership).set({ status: "revoked" }).where(eq(membership.id, otherMemberId)).run();
  expect((await response(outsider)).status).toBe(404);
  expect((await dismiss(outsider, 3)).status).toBe(404);
});

it("keeps an optional plain-text arrival note for in-person and hybrid meetups", async () => {
  const note = "We are at the long table by the window.\n<b>Not bold</b>";
  const url = await propose({ ...hybrid, arrivalNote: "  " + note + "  " });
  const { id } = await details(url);
  expect(await details(url, participant)).toMatchObject({ arrivalNote: note });
  expect((await details(await propose())).arrivalNote).toBe("");
  expect((await app.request(url, { cookie: outsider })).status).toBe(404);
  expect((await app.request(path(secondId) + "/" + id, { cookie: participant })).status).toBe(404);

  for (const invalid of [{ ...online, arrivalNote: "Find us online" }, { ...schedule, arrivalNote: "x".repeat(1_001) }, { ...schedule, arrivalNote: 7 }]) {
    expect((await send("POST", path(), invalid)).status).toBe(400);
  }
  expect((await details(await propose({ ...schedule, arrivalNote: "x".repeat(1_000) }))).arrivalNote).toHaveLength(1_000);

  // Editing the note tells members who replied, without asking them to RSVP again.
  expect((await send("POST", url + "/confirm", { expectedVersion: 1 })).status).toBe(200);
  expect((await send("PUT", url + "/rsvp", { ...reply, participationMode: "in-person" }, participant)).status).toBe(200);
  const edited = { ...hybrid, arrivalNote: "Look for the green flag.", expectedVersion: 2 };
  expect((await send("PATCH", url, edited, participant)).status).toBe(409);
  expect((await send("PATCH", url, edited)).status).toBe(200);
  expect(await details(url, participant)).toMatchObject({
    arrivalNote: "Look for the green flag.", status: "confirmed", version: 3, proposalRevision: 1,
    ownRsvp: { answer: "yes", participationMode: "in-person" },
  });
  const notices = async () => {
    const response = await app.request(path(), { cookie: participant });
    expect(response.status).toBe(200);
    return meetupPageSchema.parse(await response.json()).changeNotices.filter((notice) => notice.meetupId === id);
  };
  expect(await notices()).toEqual([{
    meetupId: id, title: hybrid.title, version: 3, needsReply: false, currentTime: null,
    change: { kind: "updated", fields: ["arrival-note"], previousTime: null },
  }]);
  const stored = JSON.stringify(app.db.select({ change: meetupChangeNotice.change }).from(meetupChangeNotice).where(eq(meetupChangeNotice.meetupId, id)).all());
  expect(stored).not.toContain("green flag");

  // A schedule change that also edits the note names both and asks for a fresh reply.
  expect((await send("PATCH", url, { ...hybrid, localStart: "2040-01-15T16:00", arrivalNote: "Back corner.", expectedVersion: 3 })).status).toBe(200);
  expect(await notices()).toMatchObject([{ version: 4, needsReply: true, change: { fields: ["start", "arrival-note"] } }]);

  // Switching to online requires removing the note, the same as the location.
  expect((await send("PATCH", url, { ...online, arrivalNote: "Back corner.", expectedVersion: 4 })).status).toBe(400);
  expect((await send("PATCH", url, { ...online, localStart: "2040-01-15T16:00", expectedVersion: 4 })).status).toBe(200);
  expect(await details(url)).toMatchObject({ mode: "online", arrivalNote: "" });
  expect(await notices()).toMatchObject([{ version: 5, change: { fields: ["participation", "location", "arrival-note"] } }]);
});
