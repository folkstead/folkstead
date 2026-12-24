import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { meetupDetailSchema, meetupPageSchema, meetupWriteResultSchema } from "#contracts/meetup";
import { AUTOMATIC_POSTS, memberExtensions, ScheduledPostsModule } from "#platform/api";
import type { AutomaticPosts, AutomaticPostWithdrawal } from "#platform/api";
import { openFeatureTestApp } from "#platform/api-testing";
import type { FeatureTestApp } from "#platform/api-testing";
import { membership } from "#platform/api/schema";
import { accountUsualTimes } from "#usual-times/api";
import { MeetupsModule } from "./meetups.module.js";
import { quietMeetupChat } from "./quiet-meetup-chat.js";
import { meetup, meetupRsvp, meetupWelcomeOffer } from "./schema.js";

const people = ["fits", "unfit", "noZone", "maybe", "no"] as const;
type Person = (typeof people)[number];
const withdrawn: AutomaticPostWithdrawal[] = [];
const recording: AutomaticPosts = {
  post: () => false,
  withdraw: (_tx, _communityId, which) => { withdrawn.push(which); return true; },
  wake: () => undefined,
};
class RecordingPosts {}

// 2040-01-15 is a Sunday. The planning zone is five hours behind UTC, and every member's own zone is UTC.
const hybrid = {
  title: "Garden walk", description: "Bring boots", localStart: "2040-01-15T13:00", planningZone: "America/New_York", utcOffsetMinutes: -300,
  durationMinutes: 60, mode: "hybrid", location: "Garden gate", meetingUrl: "https://meet.example.test/room", arrivalNote: "",
};
const answers = { fits: "yes", unfit: "yes", noZone: "yes", maybe: "maybe", no: "no" } as const;
let app: FeatureTestApp;
let communityId: string;
let owner: string;
const accounts = new Map<Person, { accountId: string; memberId: string; cookie: string }>();
function account(person: Person) {
  const found = accounts.get(person);
  if (!found) throw new Error("Missing account " + person);
  return found;
}

beforeAll(async () => {
  app = await openFeatureTestApp((db, auth) => [MeetupsModule.register(db, auth, quietMeetupChat(), memberExtensions(), ScheduledPostsModule.register(db, {
    module: RecordingPosts, providers: [{ provide: AUTOMATIC_POSTS, useValue: recording }], exports: [AUTOMATIC_POSTS],
  }), 60 * 60_000)]);
  communityId = app.createCommunity(app.register("carry-owner@example.test"), "Carried replies");
  owner = app.signIn("carry-owner@example.test");
  for (const person of people) {
    const accountId = app.register(`carry-${person}@example.test`);
    accounts.set(person, { accountId, memberId: app.join(communityId, accountId, person), cookie: app.signIn(`carry-${person}@example.test`) });
    // Sunday evening in UTC covers 12:00 to 19:00 in New York. Everyone but "unfit" has it saved.
    app.db.insert(accountUsualTimes).values({
      accountId, slots: JSON.stringify([{ day: "sun", part: person === "unfit" ? "morning" : "evening" }]),
      timeZone: person === "noZone" ? null : "UTC", checkedAt: new Date(),
    }).run();
  }
});
afterAll(async () => app?.close());
beforeEach(() => { withdrawn.length = 0; });

const path = () => `/api/communities/${communityId}/meetups`;
const send = (method: string, url: string, json: object, cookie = owner) =>
  app.request(url, { method, json, cookie, headers: { "idempotency-key": randomUUID() } });

async function details(url: string, cookie = owner) {
  const response = await app.request(url, { cookie });
  expect(response.status).toBe(200);
  return meetupDetailSchema.parse(await response.json());
}

async function answer(url: string, person: Person, value: "yes" | "maybe" | "no") {
  const current = await details(url, account(person).cookie);
  expect((await send("PUT", url + "/rsvp", {
    answer: value, participationMode: value === "no" ? null : "online", declineReason: value === "no" ? "time" : null,
    proposalRevision: current.proposalRevision, expectedRsvpVersion: current.ownRsvp.version,
  }, account(person).cookie)).status).toBe(200);
}

/** A confirmed Meetup that everyone has answered. */
async function answered(input: object = hybrid) {
  const created = await send("POST", path(), input);
  expect(created.status).toBe(201);
  const { id } = meetupWriteResultSchema.parse(await created.json());
  const url = path() + "/" + id;
  for (const person of people) await answer(url, person, answers[person]);
  expect((await send("POST", url + "/confirm", { expectedVersion: 1 })).status).toBe(200);
  withdrawn.length = 0;
  return { id, url };
}

async function edit(url: string, input: object) {
  const { version } = await details(url);
  expect((await send("PATCH", url, { ...input, expectedVersion: version })).status).toBe(200);
}

async function notice(id: string, person: Person) {
  const response = await app.request(path(), { cookie: account(person).cookie });
  return meetupPageSchema.parse(await response.json()).changeNotices.find(({ meetupId }) => meetupId === id);
}

const replies = (id: string, proposalRevision: number) => app.db.select().from(meetupRsvp)
  .where(and(eq(meetupRsvp.meetupId, id), eq(meetupRsvp.proposalRevision, proposalRevision))).all();

it("carries a Yes that usual times cover to a new time on the same day, and resets every other reply", async () => {
  const { id, url } = await answered();
  app.db.insert(meetupWelcomeOffer).values({ id: randomUUID(), communityId, meetupId: id, memberId: account("fits").memberId, proposalRevision: 1 }).run();
  const before = replies(id, 1).find(({ memberId }) => memberId === account("fits").memberId);
  expect(before?.chatNoticeDueAt).toBeInstanceOf(Date);

  await edit(url, { ...hybrid, localStart: "2040-01-15T14:30", durationMinutes: 90, arrivalNote: "Look for the green flag." });

  expect(await details(url)).toMatchObject({ status: "proposed", proposalRevision: 2, counts: { yes: 1, maybe: 0, no: 0 }, awaitingReplyCount: 4 });
  // Only the matching Yes moved, with its mode and its pending attendance notice.
  expect(replies(id, 2)).toEqual([{
    communityId, meetupId: id, memberId: account("fits").memberId, proposalRevision: 2, answer: "yes", participationMode: "online",
    declineReason: null, version: 1, chatNoticeDueAt: before?.chatNoticeDueAt, nameShareOffered: false, nameSharedWith: null,
  }]);
  expect(replies(id, 1).every(({ chatNoticeDueAt }) => chatNoticeDueAt === null)).toBe(true);
  expect(withdrawn).toEqual([{ kind: "meetup-attendance", meetupId: id, exceptMemberIds: [account("fits").memberId] }]);
  expect(app.db.select().from(meetupWelcomeOffer).where(eq(meetupWelcomeOffer.meetupId, id)).all()).toEqual([]);

  expect(await notice(id, "fits")).toMatchObject({ needsReply: false, change: { fields: ["start", "duration", "arrival-note"], replyCarried: true } });
  expect((await details(url, account("fits").cookie)).ownChangeNotice).toMatchObject({
    needsReply: false, change: { fields: ["start", "duration", "arrival-note"], replyCarried: true },
  });
  for (const person of ["unfit", "noZone", "maybe"] as const) {
    const shown = await notice(id, person);
    expect(shown, person).toMatchObject({ needsReply: true });
    expect(shown?.change, person).not.toHaveProperty("replyCarried");
    expect((await details(url, account(person).cookie)).ownRsvp, person).toMatchObject({ answer: null, version: 0 });
  }
  expect((await send("POST", url + "/confirm", { expectedVersion: 3 })).status).toBe(200);
  expect((await details(url, account("maybe").cookie)).ownChangeNotice).toMatchObject({ needsReply: true });
  expect(await notice(id, "no")).toBeUndefined();
  expect((await details(url, account("no").cookie)).ownChangeNotice).toBeUndefined();
  // Nothing the organizer reads says that a reply carried over or why.
  for (const read of [url, path()]) expect(await (await app.request(read, { cookie: owner })).text()).not.toMatch(/carried|usual/i);

  // The carried reply is an ordinary one: the member can change it, and then it is no longer described as standing.
  await answer(url, "fits", "maybe");
  expect((await notice(id, "fits"))?.change).not.toHaveProperty("replyCarried");
  expect((await notice(id, "fits"))?.needsReply).toBe(false);
  const current = (await details(url, account("fits").cookie)).ownChangeNotice;
  expect(current).toMatchObject({ needsReply: false });
  expect(current?.change).not.toHaveProperty("replyCarried");
});

it("carries over a new length alone, but not once it runs past the member's usual times", async () => {
  const { id, url } = await answered();
  await edit(url, { ...hybrid, durationMinutes: 120 });
  expect(replies(id, 2).map(({ memberId }) => memberId)).toEqual([account("fits").memberId]);
  // Sunday evening in UTC ends at 19:00 in New York, so this window also touches Monday morning.
  await edit(url, { ...hybrid, durationMinutes: 361 });
  expect(await details(url)).toMatchObject({ proposalRevision: 3, counts: { yes: 0, maybe: 0, no: 0 } });
  expect(await notice(id, "fits")).toMatchObject({ needsReply: true });
});

it("compares days in the planning zone, not in UTC", async () => {
  const late = { ...hybrid, localStart: "2040-01-15T18:00", durationMinutes: 30 };
  const { id, url } = await answered(late);
  const own = eq(accountUsualTimes.accountId, account("fits").accountId);
  const evening = { day: "sun", part: "evening" };
  app.db.update(accountUsualTimes).set({ slots: JSON.stringify([evening, { day: "mon", part: "morning" }]) }).where(own).run();
  try {
    // 20:00 in New York is already Monday in UTC, but still Sunday where the Meetup is planned.
    await edit(url, { ...late, localStart: "2040-01-15T20:00" });
    expect(replies(id, 2).map(({ memberId }) => memberId)).toEqual([account("fits").memberId]);
  } finally {
    app.db.update(accountUsualTimes).set({ slots: JSON.stringify([evening]) }).where(own).run();
  }
});

// Each new time or length is one that the "fits" member's usual times still cover, so only the other change can reset the reply.
it.each([
  ["planning zone", { localStart: "2040-01-15T13:00", planningZone: "America/Chicago", utcOffsetMinutes: -360 }],
  ["mode", { localStart: "2040-01-15T14:00", mode: "online", location: "" }],
  ["location", { localStart: "2040-01-15T14:00", location: "Pond" }],
  ["meeting link", { localStart: "2040-01-15T14:00", meetingUrl: "https://meet.example.test/new" }],
  ["location alone", { location: "Pond" }],
  ["day", { localStart: "2040-01-22T13:00" }],
])("asks everyone again when the %s changes", async (_name, changes) => {
  const { id, url } = await answered();
  await edit(url, { ...hybrid, ...changes });
  expect(await details(url)).toMatchObject({ status: "proposed", proposalRevision: 2, counts: { yes: 0, maybe: 0, no: 0 } });
  expect(replies(id, 2)).toEqual([]);
  expect(replies(id, 1).every(({ chatNoticeDueAt }) => chatNoticeDueAt === null)).toBe(true);
  expect(withdrawn).toEqual([{ kind: "meetup-attendance", meetupId: id }]);
  expect(await notice(id, "fits")).toMatchObject({ needsReply: true });
});

it("keeps every reply when only the arrival note changes, and leaves out a suspended member's Yes", async () => {
  const { id, url } = await answered();
  await edit(url, { ...hybrid, arrivalNote: "Ring the bell." });
  expect(await details(url)).toMatchObject({ status: "confirmed", proposalRevision: 1, counts: { yes: 3, maybe: 1, no: 1 } });
  expect((await notice(id, "fits"))?.change).not.toHaveProperty("replyCarried");
  const own = eq(membership.id, account("fits").memberId);
  app.db.update(membership).set({ status: "suspended" }).where(own).run();
  try {
    await edit(url, { ...hybrid, arrivalNote: "Ring the bell.", localStart: "2040-01-15T14:00" });
    expect(replies(id, 2)).toEqual([]);
  } finally {
    app.db.update(membership).set({ status: "active" }).where(own).run();
  }
});

it("replays a carried edit without changing the replies again", async () => {
  const { id, url } = await answered();
  const key = randomUUID();
  const move = () => app.request(url, {
    method: "PATCH", cookie: owner, json: { ...hybrid, localStart: "2040-01-15T14:00", expectedVersion: 2 }, headers: { "idempotency-key": key },
  });
  expect((await Promise.all([move(), move()])).map(({ status }) => status)).toEqual([200, 200]);
  expect(replies(id, 2)).toHaveLength(1);
  expect(app.db.select().from(meetup).where(eq(meetup.id, id)).get()).toMatchObject({ proposalRevision: 2, version: 3 });
});
