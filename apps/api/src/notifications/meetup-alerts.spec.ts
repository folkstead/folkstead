import { createECDH, randomBytes, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { meetupCancellationPreviewSchema, meetupSeriesProposalPreviewSchema, meetupWriteResultSchema } from "#contracts/meetup";
import { meetupBallotWriteResultSchema } from "#meetups/contracts";
import { meetup, meetupRsvp, meetupSeries, meetupSeriesRule } from "#meetups/api/schema";
import { openDirectFixture } from "../testing/direct-messages.js";
import type { DirectFixture, DirectName } from "../testing/direct-messages.js";
import { meetupPushEvent, pushDevice, pushJob } from "../db/schema/notifications.js";
import type { PushDelivery } from "./push-provider.js";

let f: DirectFixture;
const delivered: PushDelivery[] = [];
const devices = "/api/notifications/device";

beforeAll(async () => {
  f = await openDirectFixture("meetup-alerts", { push: (delivery) => {
    delivered.push(delivery);
    return Promise.resolve({ status: 201 });
  } });
});
beforeEach(() => {
  f.app.db.delete(pushDevice).run();
  delivered.length = 0;
});
afterAll(async () => f?.close());

const meetupPath = () => `/api/communities/${f.communityId}/meetups`;
const proposal = (start: Date, title = "Garden walk") => ({
  title, description: "Bring boots", localStart: start.toISOString().slice(0, 16), planningZone: "UTC", utcOffsetMinutes: 0,
  durationMinutes: 60, mode: "in-person", location: "Garden gate", meetingUrl: "", arrivalNote: "",
});

function write(who: DirectName, path: string, json: object, method = "POST", key: string = randomUUID()) {
  return f.app.request(path, { method, cookie: f.cookies[who], json, headers: { "idempotency-key": key } });
}

async function optIn(who: DirectName, categories: object, extra: object = {}) {
  const endpoint = `https://updates.push.services.mozilla.com/wpush/v2/${randomUUID()}`;
  const keys = { p256dh: createECDH("prime256v1").generateKeys().toString("base64url"), auth: randomBytes(16).toString("base64url") };
  const subscription = { endpoint, keys, timeZone: "UTC", categories: { directMessages: false, quickInvites: false, ...categories }, ...extra };
  expect((await write(who, devices, subscription, "PUT")).status).toBe(200);
  return subscription;
}

function lookup(delivery: PushDelivery, who: DirectName) {
  const { deviceId, messageId, timingRevision } = delivery.payload;
  return f.app.request(`${devices}/${deviceId}/meetups/${messageId}?timingRevision=${timingRevision}`, { cookie: f.cookies[who] });
}

it("does not backfill alerts when a saved synthetic series date is replayed", async () => {
  await optIn("alice", { meetupInvitations: true, meetupChanges: true, meetupReminders: true });
  const { db } = f.app;
  const communityId = f.communityId;
  const organizerId = f.member("owner").id;
  const now = new Date();
  const seriesId = randomUUID();
  const id = randomUUID();
  const startAt = new Date(now.getTime() + 3_600_000);
  db.insert(meetupSeries).values({ id: seriesId, communityId, organizerId, planningZone: "UTC" }).run();
  db.insert(meetupSeriesRule).values({
    seriesId, communityId, fromOrdinal: 0, localStart: startAt.toISOString().slice(0, 16), frequency: "weekly", durationMinutes: 60,
  }).run();
  const operationKey = `series:${seriesId}:0`;
  const saveSeriesDate = () => db.transaction((tx) => {
    tx.insert(meetup).values({
      id, seriesId, seriesOrdinal: 0, communityId, organizerId, status: "confirmed", startAt, planningZone: "UTC",
      createOperationKey: operationKey, createFingerprint: operationKey, title: "Synthetic weekly walk",
      description: "", durationMinutes: 60, mode: "in-person", location: "Garden gate", meetingUrl: "", arrivalNote: "",
      createdAt: now, updatedAt: now,
    }).onConflictDoNothing().run();
    tx.insert(meetupRsvp).values({
      communityId, meetupId: id, proposalRevision: 1, memberId: f.member("alice").id, answer: "yes", participationMode: "in-person", version: 1,
    }).onConflictDoNothing().run();
  });
  for (let replay = 0; replay < 2; replay++) {
    saveSeriesDate();
    expect(db.select().from(meetup).where(eq(meetup.seriesId, seriesId)).all()).toMatchObject([{ id, seriesOrdinal: 0 }]);
    await f.app.deliverPush(new Date(now.getTime() + replay * 1_000));
    expect(db.select().from(meetupPushEvent).where(eq(meetupPushEvent.meetupId, id)).all()).toEqual([]);
    expect(db.select().from(pushJob).where(eq(pushJob.category, "meetup")).all()).toEqual([]);
    expect(delivered).toEqual([]);
  }
});

it("sends one initial invitation per opted-in member and keeps series refill quiet", async () => {
  await optIn("owner", { meetupInvitations: true, meetupReplies: true, meetupReminders: true });
  await optIn("alice", { meetupInvitations: true, meetupChanges: true, meetupReminders: true });
  await optIn("bob", { meetupInvitations: true });
  const communityId = f.communityId;
  const owner = f.member("owner");
  const firstStart = new Date(Math.floor(Date.now() / 60_000) * 60_000 + 7_200_000);
  const input = { ...proposal(firstStart, "Standing garden walk"), frequency: "daily", endDate: null };
  const key = randomUUID();
  const preview = await write("owner", meetupPath() + "/series/preview", input);
  expect(preview.status).toBe(200);
  const { revision: proposalRevision } = meetupSeriesProposalPreviewSchema.parse(await preview.json());
  const create = async () => {
    const response = await write("owner", meetupPath() + "/series", { ...input, revision: proposalRevision }, "POST", key);
    expect(response.status).toBe(201);
    return meetupWriteResultSchema.parse(await response.json());
  };
  const allEvents = () => f.app.db.select().from(meetupPushEvent).where(eq(meetupPushEvent.communityId, communityId))
    .orderBy(meetupPushEvent.kind).all();
  const events = () => allEvents().filter(({ kind }) => kind !== "proposed");
  const invitations = () => allEvents().filter(({ kind }) => kind === "proposed");
  expect(allEvents()).toEqual([]);
  const first = await create();
  expect(await create()).toEqual(first);
  expect(invitations().map(({ meetupId, recipientId }) => [meetupId, recipientId])).toEqual(expect.arrayContaining([
    [first.id, f.member("alice").id], [first.id, f.member("bob").id],
  ]));
  expect(invitations()).toHaveLength(2);
  expect(events()).toEqual([]);
  const row = f.app.db.select().from(meetup).where(eq(meetup.id, first.id)).get();
  if (!row?.seriesId) throw new Error("Expected first series date");
  const { seriesId } = row;
  const projected = `series:${seriesId}:3:${firstStart.getTime() + 3 * 86_400_000}:60`;
  const dates = () => f.app.db.select().from(meetup).where(eq(meetup.seriesId, seriesId)).orderBy(meetup.seriesOrdinal).all();
  const shareKey = randomUUID();
  const share = () => write("alice", `/api/communities/${communityId}/chat/community/messages`, { meetupId: projected }, "POST", shareKey);
  expect((await share()).status).toBe(201);
  expect(dates().map(({ seriesOrdinal }) => seriesOrdinal)).toEqual([0, 3]);
  expect(events()).toEqual([]);

  const url = `${meetupPath()}/${projected}`;
  const replyKey = randomUUID();
  const confirmKey = randomUUID();
  const answer = { answer: "yes", participationMode: "in-person", proposalRevision: 1, expectedRsvpVersion: 0 };
  const reply = () => write("alice", url + "/rsvp", answer, "PUT", replyKey);
  const confirm = () => write("owner", url + "/confirm", { expectedVersion: 1 }, "POST", confirmKey);
  const replied = await reply();
  expect(replied.status).toBe(200);
  const { id } = meetupWriteResultSchema.parse(await replied.json());
  expect(await (await confirm()).json()).toEqual({ id });
  const aliceId = f.member("alice").id;
  const explicit = events();
  expect(explicit).toMatchObject([
    { kind: "confirmed", meetupId: id, recipientId: aliceId },
    { kind: "reminder", meetupId: id, recipientId: aliceId },
    { kind: "reply", meetupId: id, recipientId: owner.id },
  ]);

  expect((await write("owner", `${meetupPath()}/${first.id}/cancel`, { expectedVersion: 1 })).status).toBe(200);
  const current = dates().find(({ seriesOrdinal }) => seriesOrdinal === 1);
  if (!current) throw new Error("Expected cancellation to refill the next date");
  expect(events()).toEqual(explicit);
  f.app.db.update(meetup).set({ startAt: new Date(firstStart.getTime() - 86_400_000) }).where(eq(meetup.id, current.id)).run();
  await f.app.restart();
  expect(dates().map(({ seriesOrdinal }) => seriesOrdinal)).toEqual([0, 1, 2, 3]);
  expect(await create()).toEqual(first);
  expect((await share()).status).toBe(201);
  expect(await (await reply()).json()).toEqual({ id });
  expect(await (await confirm()).json()).toEqual({ id });
  expect((await write("alice", url + "/rsvp", { ...answer, expectedRsvpVersion: 1 }, "PUT")).status).toBe(200);
  expect(events()).toEqual(explicit);

  expect((await write("bob", url + "/rsvp", { ...answer, answer: "no", participationMode: null }, "PUT")).status).toBe(200);
  const currentDate = dates().find(({ seriesOrdinal }) => seriesOrdinal === 2);
  if (!currentDate) throw new Error("Expected the refilled date");
  const cancelPath = `${meetupPath()}/${currentDate.id}`;
  const reviewed = await f.app.request(cancelPath + "/cancel-preview", { cookie: f.cookies.owner });
  expect(reviewed.status).toBe(200);
  const { expectedVersion, revision } = meetupCancellationPreviewSchema.parse(await reviewed.json());
  expect((await write("owner", cancelPath + "/cancel", { scope: "future", expectedVersion, revision })).status).toBe(200);
  expect(events().filter(({ kind }) => kind === "cancelled")).toMatchObject([{ meetupId: id, recipientId: aliceId }]);
  expect(events().some(({ kind }) => kind === "reminder")).toBe(false);
  expect(invitations()).toHaveLength(2);
  expect(invitations().every(({ meetupId }) => meetupId === first.id)).toBe(true);
  expect(dates().map(({ seriesOrdinal, status }) => [seriesOrdinal, status])).toEqual([
    [0, "cancelled"], [1, "proposed"], [2, "cancelled"], [3, "cancelled"],
  ]);
});

it("delivers one reference-only invitation to each opted-in active member, and rechecks access at lookup", async () => {
  const alice = await optIn("alice", { meetupInvitations: true });
  await optIn("owner", { meetupInvitations: true });
  await optIn("other", { meetupInvitations: true });
  await optIn("bob", { meetupInvitations: true });
  f.setStatus("bob", "suspended");
  try {
    const start = new Date(Date.now() + 7_200_000);
    const input = proposal(start);
    const key = randomUUID();
    const first = await write("owner", meetupPath(), input, "POST", key);
    expect(first.status).toBe(201);
    const { id } = meetupWriteResultSchema.parse(await first.json());
    expect(await (await write("owner", meetupPath(), input, "POST", key)).json()).toEqual({ id });
    await f.app.deliverPush();
    expect(delivered.map(({ device }) => device.endpoint)).toEqual([alice.endpoint]);
    const alert = delivered[0];
    if (!alert) throw new Error("Expected a Meetup invitation");
    expect(Object.keys(alert.payload).sort()).toEqual(["deviceId", "kind", "messageId", "tag", "timingRevision"]);
    expect(alert.payload.kind).toBe("meetup");
    expect(await (await lookup(alert, "alice")).json()).toEqual({
      path: `/c/direct-community/meetups/${id}`, title: "Direct community", body: "Owner proposed a Meetup · Garden walk",
    });
    expect((await lookup(alert, "other")).status).toBe(404);
    const limit = `/api/communities/${f.communityId}/notifications/limit`;
    expect((await write("owner", limit, { limit: "names" }, "PUT")).status).toBe(200);
    expect(await (await lookup(alert, "alice")).json()).toMatchObject({ body: "Owner proposed a Meetup" });
    expect((await write("owner", limit, { limit: "private" }, "PUT")).status).toBe(200);
    expect(await (await lookup(alert, "alice")).json()).toMatchObject({ title: "Folkstead", body: "New activity" });
    f.setStatus("alice", "revoked");
    try { expect((await lookup(alert, "alice")).status).toBe(404); }
    finally { f.setStatus("alice", "active"); }
    expect((await write("owner", limit, { limit: "full" }, "PUT")).status).toBe(200);
  } finally {
    f.setStatus("bob", "active");
  }
});

it("groups organizer replies and replaces reminders when the Meetup proposal changes", async () => {
  await optIn("owner", { meetupReplies: true });
  const alice = await optIn("alice", { meetupReminders: true, meetupChanges: true }, { meetupReminderMinutes: 30 });
  await optIn("bob", { meetupReminders: true });
  const now = new Date();
  now.setUTCSeconds(0, 0);
  const start = new Date(now.getTime() + 7_200_000);
  const moved = new Date(start.getTime() + 7_200_000);
  vi.setSystemTime(now);
  try {
    const response = await write("owner", meetupPath(), proposal(start));
    const { id } = meetupWriteResultSchema.parse(await response.json());
    const url = `${meetupPath()}/${id}`;
    const yes = (who: DirectName, proposalRevision: number, answer = "yes") => write(who, `${url}/rsvp`, {
      answer, participationMode: answer === "no" ? null : "in-person", declineReason: null, proposalRevision, expectedRsvpVersion: 0,
    }, "PUT");
    expect((await yes("alice", 1)).status).toBe(200);
    expect((await yes("bob", 1, "no")).status).toBe(200);
    await f.app.deliverPush(now);
    expect(delivered).toHaveLength(0);
    vi.setSystemTime(now.getTime() + 10_000);
    await f.app.deliverPush(new Date());
    expect(delivered).toHaveLength(1);
    const reply = delivered[0];
    if (!reply) throw new Error("Expected a grouped organizer alert");
    expect(await (await lookup(reply, "owner")).json()).toMatchObject({ body: "New replies to your Meetup · Garden walk" });
    expect((await write("owner", `${url}/confirm`, { expectedVersion: 1 })).status).toBe(200);
    await f.app.deliverPush(new Date());
    expect(delivered).toHaveLength(2);
    expect((await write("owner", url, { ...proposal(moved), expectedVersion: 2 }, "PATCH")).status).toBe(200);
    await f.app.deliverPush(new Date());
    expect(delivered).toHaveLength(3);
    const updated = delivered.at(-1);
    if (!updated) throw new Error("Expected an alert for the changed Meetup");
    expect(updated.device.endpoint).toBe(alice.endpoint);
    expect(await (await lookup(updated, "alice")).json()).toMatchObject({ body: "Owner changed a Meetup · Garden walk" });
    expect((await yes("alice", 2)).status).toBe(200);
    expect((await write("owner", `${url}/confirm`, { expectedVersion: 3 })).status).toBe(200);
    expect((await lookup(updated, "alice")).status).toBe(404);
    vi.setSystemTime(start.getTime() - 30 * 60_000);
    await f.app.deliverPush(new Date());
    expect(delivered.filter(({ device }) => device.endpoint === alice.endpoint)).toHaveLength(2);
    const newDue = moved.getTime() - 30 * 60_000;
    vi.setSystemTime(newDue - 1);
    await f.app.deliverPush(new Date());
    expect(delivered.filter(({ device }) => device.endpoint === alice.endpoint)).toHaveLength(2);
    vi.setSystemTime(newDue);
    await f.app.deliverPush(new Date());
    const reminder = delivered.at(-1);
    if (!reminder) throw new Error("Expected a reminder at the new time");
    expect(reminder.device.endpoint).toBe(alice.endpoint);
    expect(await (await lookup(reminder, "alice")).json()).toMatchObject({ body: "Your Meetup starts soon · Garden walk" });
    expect((await write("owner", `${url}/cancel`, { expectedVersion: 4 })).status).toBe(200);
    expect((await lookup(reminder, "alice")).status).toBe(404);
    await f.app.deliverPush(new Date());
    const cancelled = delivered.at(-1);
    if (!cancelled) throw new Error("Expected a cancellation alert");
    expect(await (await lookup(cancelled, "alice")).json()).toMatchObject({ body: "Owner cancelled a Meetup · Garden walk" });
  } finally {
    vi.useRealTimers();
  }
});

it("queues a carried Yes its reminder at the new time once the Meetup is confirmed again", async () => {
  const alice = await optIn("alice", { meetupReminders: true });
  await optIn("bob", { meetupReminders: true });
  const now = new Date();
  now.setUTCDate(now.getUTCDate() + 1);
  now.setUTCHours(6, 0, 0, 0);
  const start = new Date(now.getTime() + 7 * 3_600_000);
  const moved = new Date(start.getTime() + 3_600_000);
  vi.setSystemTime(now);
  try {
    const days = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
    const usual = { slots: [{ day: days[now.getUTCDay()], part: "afternoon" }], timeZone: "UTC" };
    expect((await write("alice", "/api/account/usual-times", usual, "PUT")).status).toBe(200);
    const { id } = meetupWriteResultSchema.parse(await (await write("owner", meetupPath(), proposal(start))).json());
    const url = `${meetupPath()}/${id}`;
    for (const who of ["alice", "bob"] as const) {
      expect((await write(who, `${url}/rsvp`, { answer: "yes", participationMode: "in-person", declineReason: null,
        proposalRevision: 1, expectedRsvpVersion: 0 }, "PUT")).status).toBe(200);
    }
    const reminders = () => f.app.db.select().from(meetupPushEvent).where(eq(meetupPushEvent.meetupId, id)).all().filter(({ kind }) => kind === "reminder");
    expect((await write("owner", `${url}/confirm`, { expectedVersion: 1 })).status).toBe(200);
    expect(reminders()).toHaveLength(2);
    expect((await write("owner", url, { ...proposal(moved), expectedVersion: 2 }, "PATCH")).status).toBe(200);
    expect(reminders()).toEqual([]);
    expect((await write("owner", `${url}/confirm`, { expectedVersion: 3 })).status).toBe(200);
    const [reminder, ...others] = reminders();
    if (!reminder) throw new Error("Expected a reminder for the carried reply");
    expect(others).toEqual([]);
    expect(reminder).toMatchObject({ recipientId: f.member("alice").id, proposalRevision: 2 });
    expect(reminder.dueAt.getTime()).toBeGreaterThan(start.getTime() - 3_600_000);
    vi.setSystemTime(reminder.dueAt);
    delivered.length = 0;
    await f.app.deliverPush(new Date());
    expect(delivered.map(({ device }) => device.endpoint)).toEqual([alice.endpoint]);
  } finally {
    vi.useRealTimers();
  }
});

it("sends ballot invitations only as long as the ballot remains open", async () => {
  await optIn("alice", { meetupInvitations: true });
  const path = `/api/communities/${f.communityId}/meetup-ballots`;
  const start = Date.now() + 7_200_000;
  const option = (at: number) => ({ localStart: new Date(at).toISOString().slice(0, 16), utcOffsetMinutes: 0 });
  const input = { title: "Pick a day for the garden walk", description: "", planningZone: "UTC", durationMinutes: 60, mode: "in-person",
    options: [option(start), option(start + 86_400_000)] };
  const create = async () => {
    const response = await write("owner", path, input);
    expect(response.status).toBe(201);
    return meetupBallotWriteResultSchema.parse(await response.json()).id;
  };
  const cancelled = await create();
  expect((await write("owner", `${path}/${cancelled}/cancel`, { expectedVersion: 1 })).status).toBe(200);
  const active = await create();
  await f.app.deliverPush();
  expect(delivered).toHaveLength(1);
  const alert = delivered[0];
  if (!alert) throw new Error("Expected a ballot invitation");
  expect(await (await lookup(alert, "alice")).json()).toMatchObject({ path: `/c/direct-community/meetups/ballots/${active}` });
  expect((await write("owner", `${path}/${active}/cancel`, { expectedVersion: 1 })).status).toBe(200);
  expect((await lookup(alert, "alice")).status).toBe(404);
});

it("moves a pending reminder to the device’s new lead and discards a second device’s quiet-hour reminder", async () => {
  const alice = await optIn("alice", { meetupReminders: true });
  const bob = await optIn("bob", { meetupReminders: true });
  const now = new Date();
  now.setUTCHours(12, 0, 0, 0);
  const start = new Date(now.getTime() + 7_200_000);
  vi.setSystemTime(now);
  try {
    const response = await write("owner", meetupPath(), proposal(start));
    const { id } = meetupWriteResultSchema.parse(await response.json());
    const url = `${meetupPath()}/${id}`;
    for (const who of ["alice", "bob"] as const) {
      expect((await write(who, `${url}/rsvp`, { answer: "yes", participationMode: "in-person", declineReason: null,
        proposalRevision: 1, expectedRsvpVersion: 0 }, "PUT")).status).toBe(200);
    }
    expect((await write("owner", `${url}/confirm`, { expectedVersion: 1 })).status).toBe(200);
    expect((await write("alice", devices, { ...alice, meetupReminderMinutes: 17 }, "PUT")).status).toBe(400);
    expect((await write("alice", devices, { ...alice, meetupReminderMinutes: 15 }, "PUT")).status).toBe(200);
    expect((await write("bob", `${devices}/timing`, { endpoint: bob.endpoint, timeZone: "UTC", quietHours: { from: "13:00", until: "13:30" } }, "PUT")).status).toBe(200);
    vi.setSystemTime(now.getTime() + 91 * 60_000);
    await f.app.deliverPush(new Date());
    expect(delivered).toHaveLength(0);
    vi.setSystemTime(start.getTime() - 15 * 60_000);
    await f.app.deliverPush(new Date());
    expect(delivered.map(({ device }) => device.endpoint)).toEqual([alice.endpoint]);
    const alert = delivered[0];
    if (!alert) throw new Error("Expected a reminder at the selected lead time");
    expect((await lookup(alert, "alice")).status).toBe(200);
    const change = (answer: "maybe" | "yes", expectedRsvpVersion: number) => write("alice", `${url}/rsvp`, {
      answer, participationMode: "in-person", declineReason: null, proposalRevision: 1, expectedRsvpVersion,
    }, "PUT");
    expect((await change("maybe", 1)).status).toBe(200);
    expect((await change("yes", 2)).status).toBe(200);
    expect((await lookup(alert, "alice")).status).toBe(404);
    await f.app.deliverPush(new Date());
    expect(delivered).toHaveLength(1);
  } finally {
    vi.useRealTimers();
  }
});
