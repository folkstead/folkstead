import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { chatMessageSchema } from "#contracts/chat";
import { communitySchema } from "#contracts/community";
import { createMeetupSchema, meetupDetailSchema, meetupWriteResultSchema } from "#contracts/meetup";
import { community, membership, user } from "#platform/api/schema";
import {
  chatMessageMeetup, meetup, meetupChangeNotice, meetupMutation, meetupRsvp, meetupSeries, meetupSeriesCancellation, meetupSeriesRule, pushJob,
  virtueCrewMeetup,
} from "../db/schema.js";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";

const day = 86_400_000;
const minute = 60_000;
const no = { proposalRevision: 1, expectedRsvpVersion: 0, answer: "no", participationMode: null };
const people = ["owner", "member", "outsider"] as const;
type Person = (typeof people)[number];
let app: TestApp;
let communityId: string;
let otherCommunityId: string;
const accounts = new Map<Person, { id: string; cookie: string }>();

function account(person: Person) {
  const found = accounts.get(person);
  if (!found) throw new Error("Missing synthetic account " + person);
  return found;
}

function send(person: Person, path: string, json: object, method = "POST", key = randomUUID()) {
  return app.request(path, { method, cookie: account(person).cookie, headers: { "idempotency-key": key }, json });
}

const meetupsPath = (id = communityId) => `/api/communities/${id}/meetups`;
const chatPath = (id = communityId) => `/api/communities/${id}/chat/community/messages`;
const startsOn = (days: number) => new Date(Math.trunc(Date.now() / minute) * minute + days * day);
const localTime = (at: Date) => at.toISOString().slice(0, 16);
const future = (seriesId: string, ordinal: number, startAt: Date, duration = 60) =>
  `series:${seriesId}:${ordinal}:${startAt.getTime()}:${duration}`;

function createSeries(firstStart = startsOn(1), endDate: string | null = null) {
  const key = randomUUID();
  const input = createMeetupSchema.parse({
    title: "Reading circle", description: "Bring a short story.", localStart: localTime(firstStart),
    planningZone: "UTC", utcOffsetMinutes: 0, durationMinutes: 60, mode: "in-person", location: "Library",
    arrivalNote: "Ring the bell.",
  });
  const write = () => app.meetups().createSeries(account("owner").id, communityId, key, input, { frequency: "daily", endDate });
  const first = write();
  const row = app.db.select().from(meetup).where(eq(meetup.id, first.id)).get();
  if (!row?.seriesId) throw new Error("Expected a saved first series date");
  const { seriesId } = row;
  const target = (ordinal: number) => future(seriesId, ordinal, new Date(firstStart.getTime() + ordinal * day));
  const dates = () => app.db.select().from(meetup).where(and(eq(meetup.communityId, communityId), eq(meetup.seriesId, seriesId)))
    .orderBy(meetup.seriesOrdinal).all();
  return { first, row, seriesId, target, dates, write, input, key };
}

const readDetail = async (id: string, person: Person = "owner") => {
  const response = await app.request(`${meetupsPath()}/${id}`, { cookie: account(person).cookie });
  expect(response.status).toBe(200);
  return meetupDetailSchema.parse(await response.json());
};

beforeAll(async () => {
  app = await openTestApp();
  for (const person of people) {
    const email = `series-${person}@example.test`;
    await app.register(email);
    const row = app.db.select({ id: user.id }).from(user).where(eq(user.email, email)).get();
    if (!row) throw new Error("Expected registered account");
    accounts.set(person, { id: row.id, cookie: await app.signIn(email) });
  }
  for (const name of ["Reading group", "Other reading group"]) {
    const created = await send("owner", "/api/communities", {
      name, purpose: "Read together", guidelines: "Be kind", displayName: "Organizer", theme: "grove",
    });
    expect(created.status).toBe(201);
    const { id } = communitySchema.parse(await created.json());
    app.db.insert(membership).values({
      id: randomUUID(), communityId: id, accountId: account("member").id, displayName: "Reader", role: "member", createdAt: new Date(),
    }).run();
    if (name === "Reading group") communityId = id;
    else otherCommunityId = id;
  }
});
afterAll(async () => app?.close());

it("saves the initial date once and commits racing first replies, shares and management to the same UUID", async () => {
  const { first, row, dates, target, write, input, key } = createSeries();
  expect(write()).toEqual(first);
  expect(() => app.meetups().createSeries(account("owner").id, communityId, key, input, { frequency: "weekly", endDate: null }))
    .toThrow("Conflict");
  expect(dates()).toEqual([row]);
  expect(row).toMatchObject({ seriesOrdinal: 0, proposalRevision: 1, version: 1 });
  expect((await readDetail(first.id)).ownRsvp.answer).toBeNull();
  const projected = target(3);
  const rsvpKey = randomUUID();
  const shareKey = randomUUID();
  const confirmKey = randomUUID();
  const rsvp = () => send("member", `${meetupsPath()}/${projected}/rsvp`, no, "PUT", rsvpKey);
  const share = () => send("member", chatPath(), { meetupId: projected }, "POST", shareKey);
  const confirm = () => send("owner", `${meetupsPath()}/${projected}/confirm`, { expectedVersion: 1 }, "POST", confirmKey);
  const [savedReply, savedCard, savedConfirmation] = await Promise.all([rsvp(), share(), confirm()]);
  expect([savedReply.status, savedCard.status, savedConfirmation.status]).toEqual([200, 201, 200]);
  const { id } = meetupWriteResultSchema.parse(await savedReply.json());
  const card = chatMessageSchema.parse(await savedCard.json());
  expect(card.meetup).toMatchObject({ id, available: true });
  expect(await savedConfirmation.json()).toEqual({ id });
  expect(dates().map((date) => date.seriesOrdinal)).toEqual([0, 3]);
  expect(await readDetail(id, "member")).toMatchObject({
    status: "confirmed", version: 2, proposalRevision: 1, ownRsvp: { answer: "no", version: 1 },
  });
  expect(app.db.select().from(meetupMutation).where(eq(meetupMutation.meetupId, id)).all()).toHaveLength(2);

  await app.restart();
  expect(await (await rsvp()).json()).toEqual({ id });
  expect(await (await confirm()).json()).toEqual({ id });
  expect(chatMessageSchema.parse(await (await share()).json()).id).toBe(card.id);
  expect(dates().map((date) => date.id)).toEqual([first.id, id]);
  expect((await send("member", `${meetupsPath()}/${projected}/rsvp`, { ...no, answer: "maybe" }, "PUT", rsvpKey)).status).toBe(409);
});

it("rolls back projected saves when authorization, a reviewed date or a downstream Chat write fails", async () => {
  const { dates, row, target } = createSeries();
  const projected = target(2);
  expect((await send("outsider", chatPath(), { meetupId: projected })).status).toBe(404);
  expect((await send("member", chatPath(otherCommunityId), { meetupId: projected })).status).toBe(404);
  expect((await send("member", `${meetupsPath(otherCommunityId)}/${projected}/rsvp`, no, "PUT")).status).toBe(404);
  expect((await send("member", `${meetupsPath()}/${projected}/confirm`, { expectedVersion: 1 })).status).toBe(409);
  expect((await send("member", `${meetupsPath()}/${projected}/rsvp`, { ...no, proposalRevision: 2 }, "PUT")).status).toBe(409);
  expect((await send("member", chatPath(), { meetupId: projected, quoteMessageId: randomUUID() })).status).toBe(404);
  expect((await send("member", chatPath(), { meetupId: projected, meetupPhotoId: randomUUID() })).status).toBe(400);
  expect((await send("member", chatPath(), { meetupPhotoId: projected })).status).toBe(400);
  const mismatched = projected.slice(0, -2) + "45";
  expect((await send("member", chatPath(), { meetupId: mismatched })).status).toBe(409);

  const features = app.db.select({ switches: community.featureSwitches }).from(community).where(eq(community.id, communityId)).get();
  if (!features) throw new Error("Expected community features");
  try {
    app.db.update(community).set({ featureSwitches: JSON.stringify({ meetups: "off" }) }).where(eq(community.id, communityId)).run();
    expect((await send("member", chatPath(), { meetupId: projected })).status).toBe(404);
  } finally {
    app.db.update(community).set({ featureSwitches: features.switches }).where(eq(community.id, communityId)).run();
  }
  expect(dates()).toEqual([row]);
});

it("keeps cancellation and first actions consistent and rejects projected dates once they start", async () => {
  const firstStart = startsOn(1);
  const { first, target, dates } = createSeries(firstStart);
  const projected = target(1);
  const cancellation = () => send("owner", `${meetupsPath()}/${projected}/cancel`, { expectedVersion: 1 });
  const rsvp = () => send("member", `${meetupsPath()}/${projected}/rsvp`, no, "PUT");
  const [ended, reply] = await Promise.all([cancellation(), rsvp()]);
  expect(ended.status).toBe(200);
  const { id } = meetupWriteResultSchema.parse(await ended.json());
  expect([200, 409]).toContain(reply.status);
  if (reply.status === 200) expect(await reply.json()).toEqual({ id });
  expect(await readDetail(id)).toMatchObject({ status: "cancelled", version: 2 });
  expect((await send("member", chatPath(), { meetupId: projected })).status).toBe(409);
  expect((await rsvp()).status).toBe(409);

  const next = target(2);
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(firstStart.getTime() + 2 * day);
    expect((await send("member", `${meetupsPath()}/${next}/rsvp`, no, "PUT")).status).toBe(409);
    expect((await send("member", chatPath(), { meetupId: next })).status).toBe(409);
  } finally {
    vi.useRealTimers();
  }
  expect(dates().map(({ seriesOrdinal }) => seriesOrdinal)).toEqual([0, 1]);
  const later = await send("member", `${meetupsPath()}/${target(4)}/rsvp`, no, "PUT");
  expect(later.status).toBe(200);
  expect((await send("owner", `${meetupsPath()}/${first.id}/cancel`, { expectedVersion: 1 })).status).toBe(200);
  expect(dates().map(({ seriesOrdinal, status }) => [seriesOrdinal, status])).toEqual([
    [0, "cancelled"], [1, "cancelled"], [2, "proposed"], [4, "proposed"],
  ]);
});

it("on restart skips elapsed and reserved ordinals while keeping historical cards and replies intact", async () => {
  const { row, first, dates, seriesId } = createSeries();
  const url = `${meetupsPath()}/${first.id}`;
  expect((await send("member", url + "/rsvp", no, "PUT")).status).toBe(200);
  const share = await send("member", chatPath(), { meetupId: first.id });
  expect(share.status).toBe(201);
  const message = chatMessageSchema.parse(await share.json());
  const historyStarts = startsOn(-4);
  app.db.update(meetup).set({ startAt: historyStarts, title: "Historic title", version: 7 }).where(eq(meetup.id, row.id)).run();
  app.db.update(meetupSeriesRule).set({ localStart: localTime(historyStarts) }).where(eq(meetupSeriesRule.seriesId, seriesId)).run();
  app.db.insert(meetupSeriesCancellation).values({ communityId, seriesId, ordinal: 4 }).run();
  const inheritedLink = { communityId, sourceId: 107, meetupId: first.id };
  app.db.insert(virtueCrewMeetup).values(inheritedLink).run();
  const historicalRsvp = app.db.select().from(meetupRsvp).where(eq(meetupRsvp.meetupId, first.id)).all();
  const shares = app.db.select().from(chatMessageMeetup).where(eq(chatMessageMeetup.messageId, message.id)).all();
  const beforeNotices = app.db.select().from(meetupChangeNotice).all();
  const beforePush = app.db.select().from(pushJob).all();

  await app.restart();
  const expected = [[0, "Historic title"], [5, "Reading circle"]];
  expect(dates().map(({ seriesOrdinal, title }) => [seriesOrdinal, title])).toEqual(expected);
  expect(dates()[1]).toMatchObject({ proposalRevision: 1, version: 1, status: "proposed", arrivalNote: "Ring the bell." });
  expect(await readDetail(first.id, "member")).toMatchObject({
    title: "Historic title", version: 7, ownRsvp: { version: 1, answer: "no" },
  });
  expect(app.db.select().from(meetupRsvp).where(eq(meetupRsvp.meetupId, first.id)).all()).toEqual(historicalRsvp);
  expect(app.db.select().from(chatMessageMeetup).where(eq(chatMessageMeetup.messageId, message.id)).all()).toEqual(shares);
  expect(app.db.select().from(virtueCrewMeetup).where(eq(virtueCrewMeetup.meetupId, first.id)).get()).toEqual(inheritedLink);
  expect(app.db.select().from(meetupChangeNotice).all()).toEqual(beforeNotices);
  expect(app.db.select().from(pushJob).all()).toEqual(beforePush);
  await app.restart();
  expect(dates().map(({ seriesOrdinal, title }) => [seriesOrdinal, title])).toEqual(expected);
});

it("skips organizers who are no longer active and resumes only within each schedule's end and stop", async () => {
  const { row, dates, seriesId, target } = createSeries();
  const stopped = createSeries();
  const lastDate = startsOn(1);
  const expires = createSeries(lastDate, lastDate.toISOString().slice(0, 10));
  const scoped = and(eq(membership.communityId, communityId), eq(membership.id, row.organizerId));
  try {
    app.db.update(membership).set({ status: "suspended" }).where(scoped).run();
    expect((await send("member", chatPath(), { meetupId: target(1) })).status).toBe(404);
    // Simulate saved dates that ended during downtime. The scope and ordinary UUID are retained.
    app.db.update(meetup).set({ startAt: startsOn(-1) }).where(sql`${meetup.seriesId} in (${seriesId}, ${stopped.seriesId}, ${expires.seriesId})`).run();
    app.db.update(meetupSeries).set({ stopBeforeOrdinal: 1 }).where(eq(meetupSeries.id, stopped.seriesId)).run();
    await app.restart();
    expect(dates()).toHaveLength(1);
  } finally {
    app.db.update(membership).set({ status: "active" }).where(scoped).run();
  }
  await app.restart();
  expect(dates().map(({ seriesOrdinal }) => seriesOrdinal)).toEqual([0, 1]);
  expect(stopped.dates()).toHaveLength(1);
  expect(expires.dates()).toHaveLength(1);
});
