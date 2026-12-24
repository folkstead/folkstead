import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { chatChangesSchema, chatMessageSchema, chatPageSchema } from "../../../../libs/contracts/src/chat.js";
import { communityTabs } from "../../../../libs/contracts/src/areas.js";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { meetupDetailSchema, meetupWriteResultSchema } from "../../../../libs/contracts/src/meetup.js";
import { communitiesDashboardSchema, communityHomeSchema } from "#communities/contracts";
import { directBlock } from "#direct-messages/api";
import { meetupBallotDetailSchema, meetupBallotListSchema, meetupBallotWriteResultSchema, attendanceSharingSchema } from "#meetups/contracts";
import { storedFeatureSwitches } from "#platform/api";
import { community } from "#platform/api/schema";
import { chatMessage, meetup, meetupFeedback, meetupRsvp } from "../db/schema.js";
import { addMember, createPerson } from "../testing/community-world.js";
import { openDirectFixture } from "../testing/direct-messages.js";
import type { DirectFixture, DirectName } from "../testing/direct-messages.js";

// What turning Meetups, or one of its sub-features, off or locking it reaches, with the whole app. The switch itself is tested in libs/communities/api.
let f: DirectFixture;
let a = "";
let b = "";

beforeAll(async () => {
  f = await openDirectFixture("meetups-switch");
  a = f.communityId;
  b = f.otherCommunityId;
});
afterAll(async () => f?.close());

type Feature = "meetups" | "find-a-time" | "meetup-feedback" | "meetup-photos" | "attendee-names";
const meetupsOf = (id: string) => `/api/communities/${id}/meetups`;
const ballotsOf = (id: string) => `/api/communities/${id}/meetup-ballots`;
const sharingOf = (id: string) => `/api/communities/${id}/attendance-sharing/me`;
const chatOf = (id: string) => `/api/communities/${id}/chat/community`;
const later = () => new Date(Date.now() + 11_000);
const schedule = {
  title: "Garden walk", description: "", localStart: "2040-01-15T15:00", planningZone: "America/New_York",
  utcOffsetMinutes: -300, durationMinutes: 60, mode: "in-person", location: "Old gate",
};

async function setFeature(id: string, feature: Feature, mode: "on" | "off", expectedMode: "on" | "off") {
  // "other" owns the second community.
  const cookie = id === b ? f.cookies.other : f.cookies.owner;
  const response = await f.app.request(`/api/communities/${id}/features/${feature}`, { method: "PATCH", cookie, json: { mode, expectedMode } });
  expect(response.status).toBe(200);
}

async function staffAccess(id: string, availability: object, expected: object) {
  const response = await f.app.request(`/api/staff/communities/${id}/access`, {
    method: "PATCH", cookie: f.cookies.staff, json: { plan: "standard", availability, expected: { plan: "standard", availability: expected } },
  });
  expect(response.status).toBe(200);
}

/** Turns a feature off for the length of `body`, by the owner or by staff, and back on after. */
async function whileOff(how: "owner" | "staff", id: string, feature: Feature, body: () => Promise<void>) {
  const set = (off: boolean) => how === "owner"
    ? setFeature(id, feature, off ? "off" : "on", off ? "on" : "off")
    : staffAccess(id, off ? { [feature]: "unavailable" } : {}, off ? {} : { [feature]: "unavailable" });
  await set(true);
  try {
    await body();
  } finally {
    await set(false);
  }
}

const slugOf = (id: string) => f.app.db.select({ slug: community.slug }).from(community).where(eq(community.id, id)).get()?.slug ?? "";
const choiceOf = (id: string, feature: Feature) => {
  const row = f.app.db.select().from(community).where(eq(community.id, id)).get();
  return row ? storedFeatureSwitches(row)[feature] : undefined;
};
const featuresOf = async (id: string, name: DirectName = "alice") =>
  communitySchema.parse(await (await f.app.request(`/api/communities/${slugOf(id)}`, { cookie: f.cookies[name] })).json()).features;

interface Call { method?: string; path: string; json?: object }
function call(name: DirectName, { method, path, json }: Call) {
  return f.app.request(path, { cookie: f.cookies[name], headers: { "idempotency-key": randomUUID() }, ...(method ? { method } : {}), ...(json ? { json } : {}) });
}

async function plan(id: string, name: DirectName = "alice", changes: Partial<typeof schedule> = {}) {
  const response = await call(name, { path: meetupsOf(id), json: { ...schedule, ...changes } });
  expect(response.status).toBe(201);
  return meetupWriteResultSchema.parse(await response.json()).id;
}

async function confirm(id: string, meetupId: string, name: DirectName = "alice") {
  const detail = await detailOf(id, meetupId, name);
  expect((await call(name, { path: `${meetupsOf(id)}/${meetupId}/confirm`, json: { expectedVersion: detail.version } })).status).toBe(200);
}

async function detailOf(id: string, meetupId: string, name: DirectName) {
  const response = await call(name, { path: `${meetupsOf(id)}/${meetupId}` });
  expect(response.status).toBe(200);
  return meetupDetailSchema.parse(await response.json());
}

async function answer(id: string, meetupId: string, name: DirectName, reply: "yes" | "no" = "yes") {
  const current = await detailOf(id, meetupId, name);
  const response = await call(name, {
    method: "PUT", path: `${meetupsOf(id)}/${meetupId}/rsvp`,
    json: {
      answer: reply, participationMode: reply === "yes" ? "in-person" : null, declineReason: null,
      proposalRevision: current.proposalRevision, expectedRsvpVersion: current.ownRsvp.version,
    },
  });
  expect(response.status).toBe(200);
}

/** A Meetup that has started and was confirmed, organized by the owner, with Alice's current Yes, written directly. */
function startedMeetup(id: string) {
  const meetupId = randomUUID();
  const now = new Date();
  f.app.db.insert(meetup).values({
    id: meetupId, communityId: id, organizerId: f.member("owner", id).id, createOperationKey: randomUUID(), createFingerprint: randomUUID(), title: "Past walk",
    description: "", startAt: new Date(Date.now() - 2 * 60 * 60_000), planningZone: "UTC", durationMinutes: 60, mode: "in-person", location: "Old gate",
    meetingUrl: "", status: "confirmed", createdAt: now, updatedAt: now,
  }).run();
  f.app.db.insert(meetupRsvp).values({
    communityId: id, meetupId, memberId: f.member("alice", id).id, proposalRevision: 1, answer: "yes", participationMode: "in-person", version: 1,
  }).run();
  return meetupId;
}

// Every Meetups endpoint that does not need a prepared row, as Alice would call it.
const endpoints = (id: string, meetupId: string): Call[] => [
  { path: meetupsOf(id) },
  { path: meetupsOf(id), json: { ...schedule, title: "Nope" } },
  { path: `${meetupsOf(id)}/${meetupId}` },
  { method: "PATCH", path: `${meetupsOf(id)}/${meetupId}`, json: { ...schedule, expectedVersion: 1 } },
  { path: `${meetupsOf(id)}/${meetupId}/confirm`, json: { expectedVersion: 1 } },
  { path: `${meetupsOf(id)}/${meetupId}/cancel`, json: { expectedVersion: 1 } },
  { method: "PUT", path: `${meetupsOf(id)}/${meetupId}/rsvp`, json: { answer: "yes", participationMode: "in-person", declineReason: null, proposalRevision: 1, expectedRsvpVersion: 0 } },
  { method: "PUT", path: `${meetupsOf(id)}/${meetupId}/feedback`, json: { body: "Nope", expectedVersion: 0 } },
  { method: "PUT", path: `${meetupsOf(id)}/${meetupId}/time-suggestion`, json: { action: "suggest", localStart: "2040-01-16T15:00", utcOffsetMinutes: -300, proposalRevision: 1, expectedVersion: 0, consent: true } },
  { method: "PUT", path: `${meetupsOf(id)}/${meetupId}/change-notice/dismiss`, json: { version: 1 } },
  { path: ballotsOf(id) },
  { path: ballotsOf(id), json: { title: "Nope", description: "", planningZone: "UTC", durationMinutes: 60, mode: "online", options: [{ localStart: "2040-02-15T15:00", utcOffsetMinutes: -300 }, { localStart: "2040-02-16T15:00", utcOffsetMinutes: -300 }] } },
  { path: sharingOf(id) },
  { method: "PUT", path: sharingOf(id), json: { shown: false, expectedShown: true } },
];

const verb = (request: Call) => request.method ?? (request.json ? "POST" : "GET");

/** Every endpoint answers 404 with the body a missing community gives the same request. */
async function expectUnavailable(id: string, meetupId: string) {
  const asked = endpoints(id, meetupId);
  const missing = endpoints(randomUUID(), meetupId);
  for (const [index, request] of asked.entries()) {
    const answered = await call("alice", request);
    const expected = await call("alice", missing[index] ?? request);
    expect([verb(request), request.path, answered.status]).toEqual([verb(request), request.path, 404]);
    expect(await answered.json()).toEqual(await expected.json());
  }
}

const chatPage = async (id: string, name: DirectName = "carol") => {
  const response = await call(name, { path: chatOf(id) + "/messages" });
  expect(response.status).toBe(200);
  return chatPageSchema.parse(await response.json()).items;
};
const chatChanges = async (id: string, name: DirectName = "carol") => {
  const response = await call(name, { path: chatOf(id) + "/changes?after=0" });
  expect(response.status).toBe(200);
  // One entry for each message, as its latest change leaves it.
  return [...new Map(chatChangesSchema.parse(await response.json()).changes.map(({ message }) => [message.id, message])).values()];
};
const attendanceNotices = (messages: Awaited<ReturnType<typeof chatPage>>, meetupId: string) =>
  messages.filter(({ notice }) => notice?.kind === "meetup-attendance" && notice.meetup.id === meetupId);
const messageCount = (id: string) => f.app.db.select().from(chatMessage).where(eq(chatMessage.communityId, id)).all().length;
const noticeRows = (id: string) => f.app.db.select().from(chatMessage).where(and(eq(chatMessage.communityId, id), eq(chatMessage.noticeKind, "meetup-attendance"))).all();
const dueTimes = (id: string) => f.app.db.select({ due: meetupRsvp.chatNoticeDueAt }).from(meetupRsvp).where(eq(meetupRsvp.communityId, id)).all().map(({ due }) => due);

const both = [["off by the owner", "owner"], ["locked by staff", "staff"]] as const;

it.each(both)("hides every Meetups endpoint while Meetups is %s, and returns everything when it is on again", async (_name, how) => {
  const meetupId = await plan(a, "alice", { title: "Kept " + _name });
  await answer(a, meetupId, "bob");
  await whileOff(how, a, "meetups", async () => {
    await expectUnavailable(a, meetupId);
    const features = await featuresOf(a);
    for (const feature of ["meetups", "find-a-time", "meetup-feedback", "meetup-photos", "attendee-names"] as const) expect(features).not.toContain(feature);
    const tabs = communityTabs(communitySchema.parse(await (await f.app.request(`/api/communities/${slugOf(a)}`, { cookie: f.cookies.alice })).json())).map(({ area }) => area);
    expect(tabs).not.toContain("meetups");
  });
  const detail = await detailOf(a, meetupId, "carol");
  expect(detail).toMatchObject({ title: "Kept " + _name, counts: { yes: 1, maybe: 0, no: 0 } });
  expect(detail.attendees.map(({ displayName }) => displayName)).toEqual(["Bob"]);
  expect(await featuresOf(a)).toEqual(expect.arrayContaining(["meetups", "find-a-time", "meetup-feedback", "meetup-photos", "attendee-names"]));
});

it.each(both)("posts no delayed attendance notice that comes due while Meetups is %s, and settles its due time", async (_name, how) => {
  const meetupId = await plan(a, "alice", { title: "Due while off " + _name });
  await answer(a, meetupId, "bob");
  expect(dueTimes(a).filter((due) => due !== null)).not.toHaveLength(0);
  await whileOff(how, a, "meetups", () => {
    expect(f.app.publishDueAttendance(later())).toBe(0);
    return Promise.resolve();
  });
  expect(noticeRows(a).filter(({ noticeMeetupId }) => noticeMeetupId === meetupId)).toEqual([]);
  expect(dueTimes(a).filter((due) => due !== null)).toEqual([]);
  // It was settled, so it does not post later when Meetups is on again.
  expect(f.app.publishDueAttendance(later())).toBe(0);
  expect(noticeRows(a).filter(({ noticeMeetupId }) => noticeMeetupId === meetupId)).toEqual([]);
});

it("posts a delayed attendance notice when Meetups is on, as before", async () => {
  const meetupId = await plan(a, "alice", { title: "Due while on" });
  await answer(a, meetupId, "bob");
  expect(f.app.publishDueAttendance(later())).toBe(1);
  expect(attendanceNotices(await chatPage(a), meetupId)).toHaveLength(1);
});

it.each(both)("leaves posted attendance notices out of the Chat page and change feed while Meetups is %s, and brings them back", async (_name, how) => {
  const meetupId = await plan(a, "alice", { title: "Posted " + _name });
  await answer(a, meetupId, "bob");
  expect(f.app.publishDueAttendance(later())).toBe(1);
  const joined = (messages: Awaited<ReturnType<typeof chatPage>>) => messages.filter(({ notice }) => notice?.kind === "member-joined");
  expect(attendanceNotices(await chatPage(a), meetupId)).toHaveLength(1);
  expect(attendanceNotices(await chatChanges(a), meetupId)).toHaveLength(1);
  const joinedBefore = joined(await chatPage(a)).length;
  await whileOff(how, a, "meetups", async () => {
    expect(attendanceNotices(await chatPage(a), meetupId)).toEqual([]);
    expect(attendanceNotices(await chatChanges(a), meetupId)).toEqual([]);
    const notice = noticeRows(a).find(({ noticeMeetupId }) => noticeMeetupId === meetupId);
    // Not by id either: it is not listed, so it cannot be an anchor for a page.
    expect((await call("carol", { path: chatOf(a) + `/messages?around=${notice?.id}` })).status).toBe(404);
    // Other notices, and plain messages, are unaffected.
    expect(joined(await chatPage(a)).length).toBe(joinedBefore);
  });
  expect(attendanceNotices(await chatPage(a), meetupId)).toHaveLength(1);
  expect(attendanceNotices(await chatChanges(a), meetupId)).toHaveLength(1);
});

it.each(both)("refuses to share a Meetup into Chat while Meetups is %s, and shows an old card as unavailable", async (_name, how) => {
  const meetupId = await plan(a, "alice", { title: "Shared card " + _name });
  const shared = chatMessageSchema.parse(await (await call("bob", { path: chatOf(a) + "/messages", json: { meetupId } })).json());
  expect(shared.meetup).toMatchObject({ available: true, id: meetupId, title: "Shared card " + _name });
  const before = messageCount(a);
  await whileOff(how, a, "meetups", async () => {
    const refused = await call("bob", { path: chatOf(a) + "/messages", json: { meetupId } });
    expect(refused.status).toBe(404);
    expect(await refused.json()).toEqual({ code: "COMMUNITY_NOT_FOUND" });
    expect(messageCount(a)).toBe(before);
    expect((await chatPage(a)).find(({ id }) => id === shared.id)?.meetup).toEqual({ available: false });
    expect((await chatChanges(a)).find(({ id }) => id === shared.id)?.meetup ?? { available: false }).toEqual({ available: false });
    expect(await (await call("carol", { path: chatOf(a) + "/messages" })).text()).not.toContain("Shared card " + _name);
    // Plain messages still post.
    expect((await call("bob", { path: chatOf(a) + "/messages", json: { body: "Just text" } })).status).toBe(201);
  });
  expect((await chatPage(a)).find(({ id }) => id === shared.id)?.meetup).toMatchObject({ available: true, id: meetupId, title: "Shared card " + _name });
  expect((await call("bob", { path: chatOf(a) + "/messages", json: { meetupId } })).status).toBe(201);
});

it("projects each reader's own reply on shared cards and catches up without exposing reply details", async () => {
  const meetupId = await plan(a, "alice", { title: "Shared reply privacy" });
  const shared = chatMessageSchema.parse(await (await call("bob", { path: chatOf(a) + "/messages", json: { meetupId } })).json());
  const cardFor = async (name: DirectName) => (await chatPage(a, name)).find(({ id }) => id === shared.id)?.meetup;
  const { changeCursor } = chatPageSchema.parse(await (await call("bob", { path: chatOf(a) + "/messages" })).json());
  expect(await cardFor("alice")).toMatchObject({ viewerReply: { canRsvp: false, viewerIsOrganizer: true, ownAnswer: null } });
  expect(await cardFor("bob")).toMatchObject({ viewerReply: { canRsvp: true, ownAnswer: null, replyVersion: 0 } });
  const pending = await detailOf(a, meetupId, "bob");
  const rsvp = `${meetupsOf(a)}/${meetupId}/rsvp`;
  expect((await call("bob", { path: rsvp, method: "PUT", json: {
    answer: "no", participationMode: null, declineReason: "time", proposalRevision: pending.proposalRevision, expectedRsvpVersion: 0,
  } })).status).toBe(200);
  expect(await cardFor("bob")).toMatchObject({ viewerReply: { ownAnswer: "no", replyVersion: 1 } });
  expect(await cardFor("carol")).toMatchObject({ viewerReply: { ownAnswer: null, replyVersion: 0 } });
  expect(await cardFor("alice")).toMatchObject({ viewerReply: { ownAnswer: null, replyVersion: 0 } });
  for (const name of ["bob", "carol", "alice"] as const) {
    const response = await call(name, { path: chatOf(a) + "/changes?after=" + changeCursor });
    const payload = await response.text();
    const live = chatChangesSchema.parse(JSON.parse(payload)).changes.find(({ message }) => message.id === shared.id)?.message.meetup;
    expect(live).toEqual(await cardFor(name));
    const around = await call(name, { path: chatOf(a) + `/messages?around=${shared.id}` });
    expect(around.headers.get("cache-control")).toBe("no-store");
    const raw = await around.text();
    for (const field of ["participationMode", "declineReason", "ownAttendanceShown"]) {
      expect(payload).not.toContain(field);
      expect(raw).not.toContain(field);
    }
  }
  const d = await detailOf(a, meetupId, "alice");
  expect((await call("alice", { path: `${meetupsOf(a)}/${meetupId}/cancel`, json: { expectedVersion: d.version } })).status).toBe(200);
  expect(await cardFor("bob")).toMatchObject({ status: "cancelled", viewerReply: { canRsvp: false, ownAnswer: "no" } });
  const block = `/api/communities/${a}/members/${f.member("alice", a).id}/block`;
  expect((await call("carol", { path: block, method: "PUT" })).status).toBe(200);
  try {
    expect(await cardFor("carol")).toEqual({ available: false });
  } finally {
    expect((await call("carol", { path: block, method: "DELETE" })).status).toBe(200);
  }
  const former = await createPerson(f.app, "chat-card-former-member@example.test");
  const memberId = addMember(f.app, a, former, "Former reader");
  const read = (suffix: string) => f.app.request(chatOf(a) + suffix, { cookie: former.cookie });
  expect((await read("/messages")).status).toBe(200);
  expect((await call("owner", { path: `/api/communities/${a}/members/${memberId}`, method: "DELETE", json: {
    reason: "member-request", expectedAccessVersion: 0,
  } })).status).toBe(204);
  expect((await read("/messages")).status).toBe(404);
  expect((await read("/changes?after=" + changeCursor)).status).toBe(404);
});

it("skips a community with Meetups off on the Communities Dashboard and on Home", async () => {
  // Alice belongs to both communities. Each has an upcoming confirmed Meetup and one she has not answered.
  const names = { a: "Dashboard A " + randomUUID().slice(0, 8), b: "Dashboard B " + randomUUID().slice(0, 8) };
  // Earlier than every other Meetup in this file, so the dashboard's limit reaches them.
  const early = { localStart: "2039-01-15T15:00" };
  const inA = await plan(a, "owner", { title: names.a + " confirmed", ...early });
  const needsA = await plan(a, "owner", { title: names.a + " asks", ...early });
  await confirm(a, inA, "owner");
  const inB = await plan(b, "other", { title: names.b + " confirmed", ...early });
  const needsB = await plan(b, "other", { title: names.b + " asks", ...early });
  await confirm(b, inB, "other");
  const dashboard = async () => {
    const response = await call("alice", { path: "/api/me/communities/dashboard" });
    expect(response.status).toBe(200);
    const raw = await response.text();
    return { raw, parsed: communitiesDashboardSchema.parse(JSON.parse(raw)) };
  };
  const home = async (id: string) => {
    const response = await call("alice", { path: `/api/communities/${id}/home` });
    expect(response.status).toBe(200);
    const raw = await response.text();
    return { raw, areas: communityHomeSchema.parse(JSON.parse(raw)).areas.map(({ id: area }) => area) };
  };
  const on = await dashboard();
  expect(on.parsed.upcoming.filter(({ title }) => title.startsWith("Dashboard "))).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: inA }), expect.objectContaining({ id: inB }),
  ]));
  expect(on.parsed.needsReply.map(({ id }) => id)).toEqual(expect.arrayContaining([needsA, needsB]));
  expect((await home(a)).areas).toContain("meetups");
  await setFeature(a, "meetups", "off", "on");
  try {
    const off = await dashboard();
    for (const section of [off.parsed.upcoming, off.parsed.needsReply]) {
      expect(section.every(({ communityId }) => communityId !== a)).toBe(true);
    }
    expect(off.parsed.upcoming.map(({ id }) => id)).toContain(inB);
    expect(off.parsed.needsReply.map(({ id }) => id)).toContain(needsB);
    expect(off.raw).not.toContain(names.a);
    expect(off.raw).not.toContain(inA);
    const homeOff = await home(a);
    expect(homeOff.areas).not.toContain("meetups");
    expect(homeOff.raw).not.toContain(names.a);
    // The other community is untouched.
    expect((await home(b)).areas).toContain("meetups");
  } finally {
    await setFeature(a, "meetups", "on", "off");
  }
  expect((await dashboard()).parsed.upcoming.map(({ id }) => id)).toContain(inA);
});

it.each(["meetups", "find-a-time", "meetup-feedback", "meetup-photos", "attendee-names"] as const)("keeps %s in one community to itself, and a Meetup cannot cross communities", async (feature) => {
  const inA = await plan(a, "alice", { title: "Only in A " + feature });
  const inB = await plan(b, "alice", { title: "Only in B " + feature });
  const cardInB = chatMessageSchema.parse(await (await call("alice", { path: chatOf(b) + "/messages", json: { meetupId: inB } })).json());
  await setFeature(a, feature, "off", "on");
  try {
    // B is untouched: its endpoints, its Chat card, and sharing.
    expect((await call("bob", { path: meetupsOf(b) })).status).toBe(200);
    expect((await call("bob", { path: `${meetupsOf(b)}/${inB}` })).status).toBe(200);
    expect((await call("bob", { path: ballotsOf(b) })).status).toBe(200);
    expect((await call("bob", { path: sharingOf(b) })).status).toBe(200);
    expect((await chatPage(b, "bob")).find(({ id }) => id === cardInB.id)?.meetup).toMatchObject({ available: true, id: inB });
    expect((await call("bob", { path: chatOf(b) + "/messages", json: { meetupId: inB } })).status).toBe(201);
    expect(await featuresOf(b)).toContain(feature);
    // And a Meetup is only ever read in its own community.
    expect((await call("alice", { path: `${meetupsOf(b)}/${inA}` })).status).toBe(404);
  } finally {
    await setFeature(a, feature, "on", "off");
  }
  expect((await call("alice", { path: `${meetupsOf(a)}/${inB}` })).status).toBe(404);
  const count = messageCount(a);
  const crossed = await call("bob", { path: chatOf(a) + "/messages", json: { meetupId: inB } });
  expect(crossed.status).toBe(404);
  expect(await crossed.json()).toEqual({ code: "MEETUP_NOT_FOUND" });
  expect(messageCount(a)).toBe(count);
  // Turning the feature off in B leaves A on.
  await setFeature(b, feature, "off", "on");
  try {
    expect((await call("bob", { path: meetupsOf(a) })).status).toBe(200);
    expect((await call("bob", { path: sharingOf(a) })).status).toBe(200);
    expect(await featuresOf(a)).toContain(feature);
  } finally {
    await setFeature(b, feature, "on", "off");
  }
});

it("keeps the choices of the sub-features while Meetups is off", async () => {
  await setFeature(a, "find-a-time", "off", "on");
  const chosen = choiceOf(a, "find-a-time");
  await setFeature(a, "meetups", "off", "on");
  expect(choiceOf(a, "find-a-time")).toBe(chosen);
  await setFeature(a, "meetups", "on", "off");
  expect(choiceOf(a, "find-a-time")).toBe(chosen);
  expect(await featuresOf(a)).not.toContain("find-a-time");
  await setFeature(a, "find-a-time", "on", "off");
});

it.each(both)("hides Find a Time while it is %s, keeps polls and votes, and leaves Meetups working", async (_name, how) => {
  const created = await call("alice", {
    path: ballotsOf(a),
    json: {
      title: "Poll " + _name, description: "", planningZone: "America/New_York", durationMinutes: 60, mode: "online",
      options: [{ localStart: "2040-02-15T15:00", utcOffsetMinutes: -300 }, { localStart: "2040-02-16T15:00", utcOffsetMinutes: -300 }],
    },
  });
  expect(created.status).toBe(201);
  const ballotId = meetupBallotWriteResultSchema.parse(await created.json()).id;
  const read = async () => meetupBallotDetailSchema.parse(await (await call("bob", { path: `${ballotsOf(a)}/${ballotId}` })).json());
  const optionId = (await read()).options[0]?.id ?? "";
  expect((await call("bob", { method: "PUT", path: `${ballotsOf(a)}/${ballotId}/response`, json: { optionIds: [optionId], expectedVersion: 0 } })).status).toBe(200);
  await whileOff(how, a, "find-a-time", async () => {
    for (const request of [
      { path: ballotsOf(a) }, { path: `${ballotsOf(a)}/${ballotId}` },
      { method: "PUT", path: `${ballotsOf(a)}/${ballotId}/response`, json: { optionIds: [optionId], expectedVersion: 1 } },
      { path: `${ballotsOf(a)}/${ballotId}/cancel`, json: { expectedVersion: 1 } },
    ]) {
      const answered = await call("alice", request);
      expect([request.path, answered.status]).toEqual([request.path, 404]);
      expect(await answered.json()).toEqual({ code: "COMMUNITY_NOT_FOUND" });
    }
    expect((await call("alice", { path: meetupsOf(a) })).status).toBe(200);
    expect((await call("alice", { path: meetupsOf(a), json: { ...schedule, title: "Plain while off" } })).status).toBe(201);
    expect(await featuresOf(a)).toContain("meetups");
  });
  expect(meetupBallotListSchema.parse(await (await call("bob", { path: ballotsOf(a) })).json()).items.map(({ id }) => id)).toContain(ballotId);
  expect(await read()).toMatchObject({ title: "Poll " + _name, ownResponse: { optionIds: [optionId] } });
});

it.each(both)("hides Private Feedback while it is %s, keeps every note, and still stops a time change", async (_name, how) => {
  const started = startedMeetup(a);
  const url = `${meetupsOf(a)}/${started}`;
  const note = (body: string | null, expectedVersion: number, name: DirectName = "alice") => call(name, { method: "PUT", path: url + "/feedback", json: { body, expectedVersion } });
  expect((await note("A kind word " + _name, 0)).status).toBe(200);
  expect((await detailOf(a, started, "owner")).feedback).toMatchObject({ role: "organizer", notes: [{ body: "A kind word " + _name }] });
  await whileOff(how, a, "meetup-feedback", async () => {
    const refused = await note("Edited", 1);
    expect(refused.status).toBe(404);
    expect(await refused.json()).toEqual({ code: "COMMUNITY_NOT_FOUND" });
    expect((await note(null, 1)).status).toBe(404);
    for (const name of ["owner", "alice", "bob"] as const) expect((await detailOf(a, started, name)).feedback).toBeNull();
    expect(await (await call("owner", { path: url })).text()).not.toContain("A kind word");
    expect(await featuresOf(a)).toContain("meetups");
  });
  expect((await detailOf(a, started, "owner")).feedback).toMatchObject({ notes: [{ body: "A kind word " + _name }] });
  expect((await detailOf(a, started, "alice")).feedback).toMatchObject({ role: "author", note: { body: "A kind word " + _name, version: 1 } });
  expect((await note("Edited", 1)).status).toBe(200);

  // A Meetup with notes cannot change its time, whatever the switch says.
  const upcoming = await plan(a, "owner", { title: "Notes pin the time " + _name });
  const now = new Date();
  f.app.db.insert(meetupFeedback).values({ communityId: a, meetupId: upcoming, authorId: f.member("alice", a).id, body: "Early", version: 1, createdAt: now, updatedAt: now }).run();
  const reschedule = async () => {
    const current = await detailOf(a, upcoming, "owner");
    return call("owner", { method: "PATCH", path: `${meetupsOf(a)}/${upcoming}`, json: { ...schedule, title: "Notes pin the time " + _name, localStart: "2040-01-16T15:00", expectedVersion: current.version } });
  };
  expect((await reschedule()).status).toBe(400);
  await whileOff(how, a, "meetup-feedback", async () => {
    expect((await reschedule()).status).toBe(400);
  });
});

it("hides a blocked author's note from the organizer, and refuses to write for either side of a block, with real Direct Messages blocks", async () => {
  const started = startedMeetup(a);
  const url = `${meetupsOf(a)}/${started}/feedback`;
  const note = (body: string | null, expectedVersion: number) => call("alice", { method: "PUT", path: url, json: { body, expectedVersion } });
  expect((await note("Honest", 0)).status).toBe(200);
  const conversationId = await f.between("owner", "alice");
  for (const blocker of ["owner", "alice"] as const) {
    f.app.db.insert(directBlock).values({ communityId: a, conversationId, blockerId: f.member(blocker, a).id, createdAt: new Date() }).run();
    try {
      expect((await detailOf(a, started, "owner")).feedback).toEqual({ role: "organizer", notes: [] });
      expect((await detailOf(a, started, "alice")).feedback).toMatchObject({ role: "author", canWrite: false, note: { body: "Honest" } });
      expect((await note("Edited", 1)).status).toBe(409);
    } finally {
      f.app.db.delete(directBlock).where(eq(directBlock.conversationId, conversationId)).run();
    }
    expect((await detailOf(a, started, "owner")).feedback).toMatchObject({ notes: [{ body: "Honest" }] });
  }
  // A member who is not active is not visible either, so their note is hidden from the organizer until their access returns.
  f.setStatus("alice", "suspended", a);
  try {
    expect((await detailOf(a, started, "owner")).feedback).toEqual({ role: "organizer", notes: [] });
  } finally {
    f.setStatus("alice", "active", a);
  }
  expect((await detailOf(a, started, "owner")).feedback).toMatchObject({ notes: [{ body: "Honest" }] });
});

it.each(both)("hides names and the setting while Attendee Names is %s, keeps counts and each member's choice, and serves Chat notices unnamed", async (_name, how) => {
  const meetupId = await plan(a, "owner", { title: "Names " + _name });
  await answer(a, meetupId, "alice");
  await answer(a, meetupId, "bob");
  await answer(a, meetupId, "carol", "no");
  // Bob hides his name; Alice keeps showing hers.
  const current = attendanceSharingSchema.parse(await (await call("bob", { path: sharingOf(a) })).json());
  if (current.shown) expect((await call("bob", { method: "PUT", path: sharingOf(a), json: { shown: false, expectedShown: true } })).status).toBe(200);
  expect(f.app.publishDueAttendance(later())).toBe(1);
  const names = async () => (await detailOf(a, meetupId, "dave")).attendees.map(({ displayName }) => displayName);
  const noticeOf = async (messages: Promise<Awaited<ReturnType<typeof chatPage>>>) => attendanceNotices(await messages, meetupId)
    .map(({ author, notice }) => ({ author: author?.displayName ?? null, shared: notice?.kind === "meetup-attendance" ? notice.attendanceShared : null }));
  expect(await names()).toEqual(["Alice"]);
  const namedAlice = [{ author: "Alice", shared: true }];
  const unnamedBob = { author: null, shared: false };
  const before = await noticeOf(chatPage(a));
  expect(before).toEqual(expect.arrayContaining([...namedAlice, unnamedBob]));
  await whileOff(how, a, "attendee-names", async () => {
    const detail = await detailOf(a, meetupId, "dave");
    expect(detail.attendees).toEqual([]);
    expect(detail.counts).toEqual({ yes: 2, maybe: 0, no: 1 });
    // Nobody has a row, not even the members who are coming.
    expect((await detailOf(a, meetupId, "alice")).attendees).toEqual([]);
    for (const request of [{ path: sharingOf(a) }, { method: "PUT", path: sharingOf(a), json: { shown: true, expectedShown: false } }]) {
      const answered = await call("bob", request);
      expect([verb(request), answered.status]).toEqual([verb(request), 404]);
      expect(await answered.json()).toEqual({ code: "COMMUNITY_NOT_FOUND" });
    }
    // The stored choices are untouched, and a Meetup still works.
    expect((await detailOf(a, meetupId, "bob")).ownAttendanceShown).toBe(false);
    expect((await detailOf(a, meetupId, "alice")).ownAttendanceShown).toBe(true);
    // The notices name nobody, from the page and from the change feed.
    const unnamed = before.map(() => unnamedBob);
    expect(await noticeOf(chatPage(a))).toEqual(unnamed);
    expect(await noticeOf(chatChanges(a))).toEqual(unnamed);
  });
  expect(await names()).toEqual(["Alice"]);
  expect(attendanceSharingSchema.parse(await (await call("bob", { path: sharingOf(a) })).json())).toEqual({ shown: false });
  expect(await noticeOf(chatPage(a))).toEqual(before);
  expect(await noticeOf(chatChanges(a))).toEqual(before);
});

it("keeps private time suggestions working across sub-feature switches and enforces real blocks and lost-access expiry per community", async () => {
  const inA = await plan(a, "owner", { title: "Suggest A" });
  const inB = await plan(b, "other", { title: "Suggest B" });
  const suggest = (id: string, meetupId: string, name: DirectName, json: object) => call(name, {
    method: "PUT", path: `${meetupsOf(id)}/${meetupId}/time-suggestion`, json,
  });
  const slot = { action: "suggest", localStart: "2040-01-16T15:00", utcOffsetMinutes: -300, proposalRevision: 1, expectedVersion: 0, consent: true };

  // Find a Time, Private Feedback, and Attendee Names off do not disable private time suggestions.
  await setFeature(a, "find-a-time", "off", "on");
  await setFeature(a, "meetup-feedback", "off", "on");
  await setFeature(a, "attendee-names", "off", "on");
  try {
    expect((await suggest(a, inA, "alice", slot)).status).toBe(200);
    expect((await detailOf(a, inA, "owner")).timeSuggestions).toEqual({
      role: "organizer", suggestions: [{ authorDisplayName: "Alice", startAt: "2040-01-16T20:00:00.000Z" }],
    });
  } finally {
    await setFeature(a, "attendee-names", "on", "off");
    await setFeature(a, "meetup-feedback", "on", "off");
    await setFeature(a, "find-a-time", "on", "off");
  }
  expect((await suggest(b, inB, "alice", slot)).status).toBe(200);

  // Real Direct Messages block in either direction hides A's suggestion, blocks editing, keeps withdrawal, and leaves B untouched.
  const conversationId = await f.between("owner", "alice");
  for (const blocker of ["owner", "alice"] as const) {
    f.app.db.insert(directBlock).values({ communityId: a, conversationId, blockerId: f.member(blocker, a).id, createdAt: new Date() }).run();
    try {
      expect((await detailOf(a, inA, "owner")).timeSuggestions).toEqual({ role: "organizer", suggestions: [] });
      expect((await detailOf(a, inA, "alice")).timeSuggestions).toMatchObject({ canWrite: false, suggestion: { startAt: "2040-01-16T20:00:00.000Z" } });
      expect((await suggest(a, inA, "alice", { ...slot, localStart: "2040-01-17T15:00", expectedVersion: 1 })).status).toBe(409);
      expect((await detailOf(b, inB, "other")).timeSuggestions).toEqual({
        role: "organizer", suggestions: [{ authorDisplayName: "Alice elsewhere", startAt: "2040-01-16T20:00:00.000Z" }],
      });
    } finally {
      f.app.db.delete(directBlock).where(eq(directBlock.conversationId, conversationId)).run();
    }
  }

  // Suspending Alice in community A expires her suggestion there permanently (even after restore), while leaving B intact.
  const suspendRes = await call("owner", {
    method: "PATCH", path: `/api/communities/${a}/members/${f.member("alice", a).id}/access`,
    json: { status: "suspended", expectedAccessVersion: 0 },
  });
  expect(suspendRes.status).toBe(200);
  expect((await detailOf(a, inA, "owner")).timeSuggestions).toEqual({ role: "organizer", suggestions: [] });
  expect((await detailOf(b, inB, "other")).timeSuggestions).toEqual({
    role: "organizer", suggestions: [{ authorDisplayName: "Alice elsewhere", startAt: "2040-01-16T20:00:00.000Z" }],
  });
  const restoreRes = await call("owner", {
    method: "PATCH", path: `/api/communities/${a}/members/${f.member("alice", a).id}/access`,
    json: { status: "active", expectedAccessVersion: 1 },
  });
  expect(restoreRes.status).toBe(200);
  expect((await detailOf(a, inA, "owner")).timeSuggestions).toEqual({ role: "organizer", suggestions: [] });
  expect((await detailOf(a, inA, "alice")).timeSuggestions).toEqual({ role: "member", suggestion: null, version: 0, canWrite: true });
});
