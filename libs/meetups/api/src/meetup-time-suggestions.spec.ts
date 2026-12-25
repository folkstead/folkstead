import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import {
  meetupDetailSchema, meetupSeriesDatesSchema, meetupSeriesProposalPreviewSchema, meetupWriteResultSchema, saveMeetupTimeSuggestionSchema,
} from "#contracts/meetup";
import { CommunityWakeups, memberExtensions } from "#platform/api";
import type { MemberBlocks } from "#platform/api";
import { openFeatureTestApp } from "#platform/api-testing";
import type { FeatureTestApp } from "#platform/api-testing";
import { membership } from "#platform/api/schema";
import { accountUsualTimes } from "#usual-times/api";
import { meetupMemberLifecycle } from "./meetup-member-lifecycle.js";
import { MeetupsModule } from "./meetups.module.js";
import { quietMeetupChat } from "./quiet-meetup-chat.js";
import { meetup, meetupTimeSuggestion } from "./schema.js";

const people = ["owner", "admin", "host", "alice", "bob", "carol", "dave", "outsider"] as const;
type Person = typeof people[number];

let app: FeatureTestApp;
let communityId: string;
let otherId: string;
const cookies = new Map<Person, string>();
const members = new Map<Person, string>();
const otherMembers = new Map<Person, string>();
const accounts = new Map<Person, string>();
const alerts = vi.fn();
const blockedPairs = new Set<string>();
const pair = (first: string, second: string) => [first, second].sort().join("|");
const fakeBlocks: MemberBlocks = {
  blockedWith: (_db, _communityId, memberId) => new Set([...blockedPairs].flatMap((key) => {
    const [low = "", high = ""] = key.split("|");
    return low === memberId ? [high] : high === memberId ? [low] : [];
  })),
};

const cookie = (person: Person) => cookies.get(person) ?? "";
const path = (id = communityId) => "/api/communities/" + id + "/meetups";
const schedule = {
  title: "Lake walk", description: "", localStart: "2040-06-15T18:30", planningZone: "America/New_York",
  utcOffsetMinutes: -240, durationMinutes: 60, mode: "in-person", location: "Boat dock",
};
const altSlot = { localStart: "2040-06-16T10:00", utcOffsetMinutes: -240 };
const altSlot2 = { localStart: "2040-06-15T19:00", utcOffsetMinutes: -240 };
const altSlotEarly = { localStart: "2040-06-15T14:00", utcOffsetMinutes: -240 };

function member(person: Person) {
  return members.get(person) ?? "";
}

function accountOf(person: Person) {
  const id = accounts.get(person);
  if (!id) throw new Error("Missing fixture account");
  return id;
}

function block(blocker: Person, other: Person) {
  const key = pair(member(blocker), member(other));
  blockedPairs.add(key);
  return () => { blockedPairs.delete(key); };
}

beforeAll(async () => {
  app = await openFeatureTestApp((db, auth) => [
    MeetupsModule.register(db, auth, quietMeetupChat(), memberExtensions({ blocks: fakeBlocks }), undefined, undefined, undefined, undefined, alerts),
  ]);
  for (const person of people) {
    const email = `suggest-${person}@example.test`;
    accounts.set(person, app.register(email));
    cookies.set(person, app.signIn(email));
  }
  communityId = app.createCommunity(accountOf("owner"), "Suggestion community");
  otherId = app.createCommunity(accountOf("owner"), "Other suggestion community");
  for (const person of ["admin", "host", "alice", "bob", "carol", "dave"] as const) {
    for (const [id, ids] of [[communityId, members], [otherId, otherMembers]] as const) {
      const memberId = randomUUID();
      ids.set(person, memberId);
      app.db.insert(membership).values({
        id: memberId, communityId: id, accountId: accountOf(person),
        displayName: person + (id === communityId ? "" : " elsewhere"),
        role: person === "admin" ? "admin" : "member",
        createdAt: new Date(),
      }).run();
    }
  }
});
afterAll(async () => app?.close());

function send(method: string, url: string, json: object, person: Person, key = randomUUID()) {
  return app.request(url, { method, json, cookie: cookie(person), headers: { "idempotency-key": key } });
}

async function propose(json: object = schedule, scopedPath = path(), organizer: Person = "host") {
  const created = await send("POST", scopedPath, json, organizer);
  expect(created.status).toBe(201);
  const id = meetupWriteResultSchema.parse(await created.json()).id;
  return { id, url: scopedPath + "/" + id };
}

async function details(url: string, person: Person) {
  const response = await app.request(url, { cookie: cookie(person) });
  expect(response.status).toBe(200);
  return meetupDetailSchema.parse(await response.json());
}

function suggest(url: string, person: Person, slot = altSlot, overrides: object = {}, key = randomUUID()) {
  return send("PUT", url + "/time-suggestion", {
    action: "suggest", ...slot, proposalRevision: 1, expectedVersion: 0, consent: true, ...overrides,
  }, person, key);
}

function withdraw(url: string, person: Person, expectedVersion = 1, proposalRevision = 1, key = randomUUID()) {
  return send("PUT", url + "/time-suggestion", {
    action: "withdraw", proposalRevision, expectedVersion,
  }, person, key);
}

function rsvp(url: string, person: Person, json: object) {
  return send("PUT", url + "/rsvp", {
    proposalRevision: 1, expectedRsvpVersion: 0, answer: "no", participationMode: null, declineReason: null, ...json,
  }, person);
}

it("validates suggestion and withdrawal inputs and requires explicit consent", () => {
  expect(saveMeetupTimeSuggestionSchema.safeParse({
    action: "suggest", ...altSlot, proposalRevision: 1, expectedVersion: 0, consent: true,
  }).success).toBe(true);
  expect(saveMeetupTimeSuggestionSchema.safeParse({
    action: "withdraw", proposalRevision: 1, expectedVersion: 1,
  }).success).toBe(true);
  for (const bad of [
    { action: "suggest", ...altSlot, proposalRevision: 1, expectedVersion: 0 },
    { action: "suggest", ...altSlot, proposalRevision: 1, expectedVersion: 0, consent: false },
    { action: "suggest", ...altSlot, proposalRevision: 1, expectedVersion: -1, consent: true },
    { action: "suggest", localStart: "2040-06-16", utcOffsetMinutes: -240, proposalRevision: 1, expectedVersion: 0, consent: true },
    { action: "suggest", ...altSlot, proposalRevision: 1, expectedVersion: 0, consent: true, answer: "no" },
    { action: "withdraw", proposalRevision: 1, expectedVersion: 0 },
    { action: "withdraw", proposalRevision: 1, expectedVersion: 1, extra: true },
  ]) expect(saveMeetupTimeSuggestionSchema.safeParse(bad).success).toBe(false);
});

it("keeps suggestions independent of RSVP answers, reasons, and timing, and visible only to the organizer", async () => {
  const { url } = await propose();
  // Declining alone with 'time' sends no suggestion.
  expect((await rsvp(url, "alice", { answer: "no", declineReason: "time" })).status).toBe(200);
  expect((await details(url, "host")).timeSuggestions).toEqual({ role: "organizer", suggestions: [] });
  expect((await details(url, "alice")).timeSuggestions).toEqual({ role: "member", suggestion: null, version: 0, canWrite: true });

  // Four members with different RSVP states (No+time, Maybe, Yes, and no answer) suggest times in reverse order.
  expect((await rsvp(url, "bob", { answer: "maybe", participationMode: "in-person" })).status).toBe(200);
  expect((await rsvp(url, "carol", { answer: "yes", participationMode: "in-person" })).status).toBe(200);
  // dave gives no reply at all.

  // Submit in non-alphabetical / non-chronological order to confirm ordering carries no reply-linked timing.
  expect((await suggest(url, "dave", altSlot)).status).toBe(200);
  expect((await suggest(url, "carol", altSlot)).status).toBe(200);
  expect((await suggest(url, "bob", altSlot)).status).toBe(200);
  expect((await suggest(url, "alice", altSlot)).status).toBe(200);

  const hostView = await details(url, "host");
  const expectedStart = "2040-06-16T14:00:00.000Z";
  expect(hostView.timeSuggestions).toEqual({
    role: "organizer",
    suggestions: [
      { authorDisplayName: "alice", startAt: expectedStart },
      { authorDisplayName: "bob", startAt: expectedStart },
      { authorDisplayName: "carol", startAt: expectedStart },
      { authorDisplayName: "dave", startAt: expectedStart },
    ],
  });
  // Every suggestion entry has identical keys: authorDisplayName and startAt only.
  if (hostView.timeSuggestions?.role === "organizer") {
    for (const entry of hostView.timeSuggestions.suggestions) {
      expect(Object.keys(entry).sort()).toEqual(["authorDisplayName", "startAt"]);
    }
  }
  // Changing or clearing an RSVP leaves the suggestion untouched.
  expect((await rsvp(url, "alice", { answer: "yes", participationMode: "in-person", declineReason: null, expectedRsvpVersion: 1 })).status).toBe(200);
  expect((await rsvp(url, "carol", { answer: null, participationMode: null, declineReason: null, expectedRsvpVersion: 1 })).status).toBe(200);
  expect((await details(url, "host")).timeSuggestions).toEqual(hostView.timeSuggestions);

  // Non-organizing owner, admin, and ordinary members see only their own member slot, never others' suggestions.
  for (const person of ["owner", "admin"] as const) {
    const view = await details(url, person);
    expect(view.timeSuggestions).toEqual({ role: "member", suggestion: null, version: 0, canWrite: true });
    expect(JSON.stringify(view.timeSuggestions)).not.toContain("alice");
  }
  expect((await details(url, "alice")).timeSuggestions).toEqual({
    role: "member", suggestion: { startAt: expectedStart }, version: 1, canWrite: true,
  });

  // Organizer cannot suggest to themselves.
  expect((await suggest(url, "host", altSlot)).status).toBe(409);

  // Sending/withdrawing a suggestion never changes RSVP counts or decline reason totals.
  const before = await details(url, "host");
  expect((await withdraw(url, "bob", 1)).status).toBe(200);
  const after = await details(url, "host");
  expect(after.counts).toEqual(before.counts);
  expect(after.declineReasons).toEqual(before.declineReasons);
  expect((await details(url, "bob")).ownRsvp).toMatchObject({ answer: "maybe", version: 1 });
});

it("orders organizer suggestions by suggested start time then name, regardless of submission order", async () => {
  const { url } = await propose();
  expect((await suggest(url, "carol", altSlot)).status).toBe(200);
  expect((await suggest(url, "bob", altSlotEarly)).status).toBe(200);
  expect((await suggest(url, "alice", altSlot2)).status).toBe(200);
  const view = await details(url, "host");
  expect(view.timeSuggestions).toEqual({
    role: "organizer",
    suggestions: [
      { authorDisplayName: "bob", startAt: "2040-06-15T18:00:00.000Z" },
      { authorDisplayName: "alice", startAt: "2040-06-15T23:00:00.000Z" },
      { authorDisplayName: "carol", startAt: "2040-06-16T14:00:00.000Z" },
    ],
  });
});

it("handles replacement, withdrawal tombstones, stale revisions, concurrent writes, and idempotent retries", async () => {
  const { url } = await propose();
  const key = randomUUID();
  expect((await suggest(url, "alice", altSlot, {}, key)).status).toBe(200);
  // Safe replay with same key & payload; conflicting payload with same key is rejected.
  expect((await suggest(url, "alice", altSlot, {}, key)).status).toBe(200);
  expect((await suggest(url, "alice", altSlot2, {}, key)).status).toBe(409);
  expect((await details(url, "alice")).timeSuggestions).toMatchObject({ version: 1, suggestion: { startAt: "2040-06-16T14:00:00.000Z" } });

  // Concurrent replace race: only one succeeds, the other gets MEETUP_STALE.
  const [first, second] = await Promise.all([
    suggest(url, "alice", altSlot2, { expectedVersion: 1 }),
    suggest(url, "alice", altSlotEarly, { expectedVersion: 1 }),
  ]);
  expect([first.status, second.status].sort()).toEqual([200, 409]);

  // Withdraw advances version to 3 and stores a tombstone so stale tabs cannot restore the suggestion.
  expect((await withdraw(url, "alice", 2)).status).toBe(200);
  expect((await details(url, "alice")).timeSuggestions).toEqual({ role: "member", suggestion: null, version: 3, canWrite: true });
  expect((await details(url, "host")).timeSuggestions).toEqual({ role: "organizer", suggestions: [] });

  for (const staleVersion of [0, 1, 2]) {
    const staleSuggest = await suggest(url, "alice", altSlot, { expectedVersion: staleVersion });
    expect(staleSuggest.status).toBe(409);
    expect(await staleSuggest.json()).toMatchObject({ code: "MEETUP_STALE" });
  }
  const staleWithdraw = await withdraw(url, "alice", 2);
  expect(staleWithdraw.status).toBe(409);
  expect(await staleWithdraw.json()).toMatchObject({ code: "MEETUP_STALE" });
  // Withdrawing again with current version when already withdrawn is unavailable.
  expect((await withdraw(url, "alice", 3)).status).toBe(409);

  // Re-suggesting with version 3 succeeds.
  expect((await suggest(url, "alice", altSlot, { expectedVersion: 3 })).status).toBe(200);
  expect((await details(url, "alice")).timeSuggestions).toEqual({
    role: "member", suggestion: { startAt: "2040-06-16T14:00:00.000Z" }, version: 4, canWrite: true,
  });

  // Wrong proposalRevision is stale.
  const wrongRev = await suggest(url, "bob", altSlot, { proposalRevision: 2, expectedVersion: 0 });
  expect(wrongRev.status).toBe(409);
  expect(await wrongRev.json()).toMatchObject({ code: "MEETUP_STALE" });
});

it("rejects past, non-existent DST, wrong-offset, and unchanged times", async () => {
  const { url } = await propose();
  expect((await suggest(url, "alice", { localStart: "2020-01-15T10:00", utcOffsetMinutes: -300 })).status).toBe(400);
  expect((await suggest(url, "alice", { localStart: "2040-03-11T02:30", utcOffsetMinutes: -300 })).status).toBe(400);
  expect((await suggest(url, "alice", { localStart: "2040-06-16T10:00", utcOffsetMinutes: -300 })).status).toBe(400);
  const same = await suggest(url, "alice", { localStart: schedule.localStart, utcOffsetMinutes: schedule.utcOffsetMinutes });
  expect(same.status).toBe(400);
  expect(await same.json()).toMatchObject({ fieldErrors: { localStart: ["Choose a different date or start time."] } });
});

it("reads a suggestion in the sender’s zone when one is sent, and keeps the Meetup’s zone", async () => {
  const { id, url } = await propose();
  const pacific = { localStart: "2040-06-16T07:00", utcOffsetMinutes: -420, timeZone: "America/Los_Angeles" };
  expect((await suggest(url, "alice", pacific)).status).toBe(200);
  expect((await details(url, "alice")).timeSuggestions).toMatchObject({ suggestion: { startAt: "2040-06-16T14:00:00.000Z" } });
  expect((await details(url, "host")).planningZone).toBe("America/New_York");
  expect(app.db.select().from(meetup).where(eq(meetup.id, id)).get()?.planningZone).toBe("America/New_York");

  for (const bad of [
    { ...pacific, timeZone: "America/Nowhere" },
    { ...pacific, timeZone: "" },
    { ...pacific, utcOffsetMinutes: -240 },
    // The clocks skip 2:30 that night.
    { localStart: "2040-03-11T02:30", utcOffsetMinutes: -480, timeZone: "America/Los_Angeles" },
  ]) expect((await suggest(url, "alice", bad, { expectedVersion: 1 })).status).toBe(400);

  // 1:30 happens twice that night, and the offset says which is meant.
  for (const [version, utcOffsetMinutes, startAt] of [[1, -420, "2040-11-04T08:30:00.000Z"], [2, -480, "2040-11-04T09:30:00.000Z"]] as const) {
    const repeated = { localStart: "2040-11-04T01:30", utcOffsetMinutes, timeZone: "America/Los_Angeles" };
    expect((await suggest(url, "alice", repeated, { expectedVersion: version })).status).toBe(200);
    expect((await details(url, "alice")).timeSuggestions).toMatchObject({ suggestion: { startAt } });
  }
});

it("expires suggestions on reschedule while carrying over eligible same-day Yes replies, and keeps them on title-only edits", async () => {
  const { id, url } = await propose();
  // Give carol usual times covering Friday evening in America/New_York (2040-06-15 is a Friday).
  app.db.insert(accountUsualTimes).values({
    accountId: accountOf("carol"),
    slots: JSON.stringify([{ day: "fri", part: "evening" }]),
    timeZone: "America/New_York",
    checkedAt: new Date(),
  }).onConflictDoUpdate({
    target: accountUsualTimes.accountId,
    set: { slots: JSON.stringify([{ day: "fri", part: "evening" }]), timeZone: "America/New_York", checkedAt: new Date() },
  }).run();
  expect((await rsvp(url, "carol", { answer: "yes", participationMode: "in-person" })).status).toBe(200);
  expect((await rsvp(url, "alice", { answer: "no", declineReason: "time" })).status).toBe(200);
  expect((await suggest(url, "alice", altSlot2)).status).toBe(200);

  // Title-only edit keeps proposalRevision and keeps the suggestion.
  expect((await send("PATCH", url, { ...schedule, title: "Sunset lake walk", expectedVersion: 1 }, "host")).status).toBe(200);
  expect((await details(url, "host")).timeSuggestions).toEqual({
    role: "organizer", suggestions: [{ authorDisplayName: "alice", startAt: "2040-06-15T23:00:00.000Z" }],
  });

  // Same-day reschedule to 19:00 expires the old suggestion AND carries over carol's Yes.
  expect((await send("PATCH", url, {
    ...schedule, title: "Sunset lake walk", localStart: altSlot2.localStart, utcOffsetMinutes: altSlot2.utcOffsetMinutes, expectedVersion: 2,
  }, "host")).status).toBe(200);
  const after = await details(url, "host");
  expect(after.proposalRevision).toBe(2);
  expect(after.timeSuggestions).toEqual({ role: "organizer", suggestions: [] });
  expect(after.counts).toEqual({ yes: 1, maybe: 0, no: 0 });
  expect((await details(url, "carol")).ownRsvp).toMatchObject({ answer: "yes" });
  expect((await details(url, "alice")).timeSuggestions).toEqual({ role: "member", suggestion: null, version: 0, canWrite: true });
  expect(app.db.select().from(meetupTimeSuggestion).where(eq(meetupTimeSuggestion.meetupId, id)).all()).toEqual([]);

  // Old revision write is rejected as stale.
  expect((await suggest(url, "alice", altSlot, { proposalRevision: 1, expectedVersion: 0 })).status).toBe(409);
  // New revision write succeeds.
  expect((await suggest(url, "alice", altSlot, { proposalRevision: 2, expectedVersion: 0 })).status).toBe(200);
});

it("expires suggestions on cancellation and once the meetup starts", async () => {
  const { id, url } = await propose();
  expect((await suggest(url, "alice", altSlot)).status).toBe(200);
  expect((await send("POST", url + "/cancel", { expectedVersion: 1 }, "host")).status).toBe(200);
  expect((await details(url, "host")).timeSuggestions).toBeNull();
  expect((await details(url, "alice")).timeSuggestions).toBeNull();
  expect((await suggest(url, "alice", altSlot2, { expectedVersion: 0 })).status).toBe(409);
  expect((await withdraw(url, "alice", 1)).status).toBe(409);
  expect(app.db.select().from(meetupTimeSuggestion).where(eq(meetupTimeSuggestion.meetupId, id)).all()).toEqual([]);

  const started = await propose();
  expect((await suggest(started.url, "alice", altSlot)).status).toBe(200);
  app.db.update(meetup).set({ startAt: new Date(Date.now() - 60_000) }).where(eq(meetup.id, started.id)).run();
  expect((await details(started.url, "host")).timeSuggestions).toBeNull();
  expect((await details(started.url, "alice")).timeSuggestions).toBeNull();
  expect((await suggest(started.url, "alice", altSlot2, { expectedVersion: 1 })).status).toBe(409);
  expect((await withdraw(started.url, "alice", 1)).status).toBe(409);
});

it("enforces blocks in either direction while keeping withdrawal possible", async () => {
  for (const [blocker, other] of [["host", "alice"], ["alice", "host"]] as const) {
    const { url } = await propose();
    expect((await suggest(url, "alice", altSlot)).status).toBe(200);
    const unblock = block(blocker, other);
    expect((await details(url, "host")).timeSuggestions).toEqual({ role: "organizer", suggestions: [] });
    expect((await details(url, "alice")).timeSuggestions).toEqual({
      role: "member", suggestion: { startAt: "2040-06-16T14:00:00.000Z" }, version: 1, canWrite: false,
    });
    expect((await suggest(url, "alice", altSlot2, { expectedVersion: 1 })).status).toBe(409);
    // Withdrawal stays possible while blocked, and remains withdrawn after unblocking.
    expect((await withdraw(url, "alice", 1)).status).toBe(200);
    expect((await details(url, "alice")).timeSuggestions).toEqual({ role: "member", suggestion: null, version: 2, canWrite: false });
    unblock();
    expect((await details(url, "host")).timeSuggestions).toEqual({ role: "organizer", suggestions: [] });

    // Blocking before sending prevents sending at all.
    const blockedBefore = block(blocker, other);
    expect((await details(url, "alice")).timeSuggestions).toEqual({ role: "member", suggestion: null, version: 2, canWrite: false });
    expect((await suggest(url, "alice", altSlot, { expectedVersion: 2 })).status).toBe(409);
    blockedBefore();
  }
});

it("hides inactive members' suggestions and stops writing when the organizer is inactive while keeping withdrawal", async () => {
  const { url } = await propose();
  expect((await suggest(url, "alice", altSlot)).status).toBe(200);
  app.db.update(membership).set({ status: "suspended" }).where(eq(membership.id, member("alice"))).run();
  expect((await details(url, "host")).timeSuggestions).toEqual({ role: "organizer", suggestions: [] });
  app.db.update(membership).set({ status: "active" }).where(eq(membership.id, member("alice"))).run();

  app.db.update(membership).set({ status: "revoked" }).where(eq(membership.id, member("host"))).run();
  expect((await details(url, "alice")).timeSuggestions).toMatchObject({ canWrite: false, suggestion: { startAt: "2040-06-16T14:00:00.000Z" } });
  expect((await suggest(url, "alice", altSlot2, { expectedVersion: 1 })).status).toBe(409);
  expect((await withdraw(url, "alice", 1)).status).toBe(200);
  app.db.update(membership).set({ status: "active" }).where(eq(membership.id, member("host"))).run();
});

it("scopes suggestions strictly to their community and emits no broadcasts or alerts", async () => {
  const { id, url } = await propose();
  const other = await propose(schedule, path(otherId));
  const notifySpy = vi.spyOn(CommunityWakeups.prototype, "notify");
  const notifyMembersSpy = vi.spyOn(CommunityWakeups.prototype, "notifyMembers");
  alerts.mockClear();
  try {
    expect((await suggest(url, "alice", altSlot)).status).toBe(200);
    expect((await suggest(url, "alice", altSlot2, { expectedVersion: 1 })).status).toBe(200);
    expect((await withdraw(url, "alice", 2)).status).toBe(200);
    expect(notifySpy).not.toHaveBeenCalled();
    expect(notifyMembersSpy).not.toHaveBeenCalled();
    expect(alerts).not.toHaveBeenCalled();
  } finally {
    notifySpy.mockRestore();
    notifyMembersSpy.mockRestore();
  }

  // Foreign community and outsider isolation.
  expect((await suggest(url, "alice", altSlot, { expectedVersion: 3 })).status).toBe(200);
  expect((await suggest(other.url, "alice", altSlotEarly)).status).toBe(200);
  expect((await details(url, "host")).timeSuggestions).toEqual({
    role: "organizer", suggestions: [{ authorDisplayName: "alice", startAt: "2040-06-16T14:00:00.000Z" }],
  });
  expect((await details(other.url, "host")).timeSuggestions).toEqual({
    role: "organizer", suggestions: [{ authorDisplayName: "alice elsewhere", startAt: "2040-06-15T18:00:00.000Z" }],
  });
  expect((await suggest(path(otherId) + "/" + id, "alice", altSlot)).status).toBe(404);
  expect((await suggest(url, "outsider", altSlot)).status).toBeGreaterThanOrEqual(400);
});

it("supports projected series dates and rolls back materialization on rejected suggestions", async () => {
  const proposal = { ...schedule, title: "Weekly lake walk", frequency: "weekly" as const, endDate: "2040-07-13" };
  const preview = meetupSeriesProposalPreviewSchema.parse(await (await send("POST", path() + "/series/preview", proposal, "host")).json());
  const created = await send("POST", path() + "/series", { ...proposal, revision: preview.revision }, "host");
  expect(created.status).toBe(201);
  const firstId = meetupWriteResultSchema.parse(await created.json()).id;
  const firstDetail = await details(path() + "/" + firstId, "host");
  const seriesId = firstDetail.seriesId;
  if (!seriesId) throw new Error("Expected seriesId");

  const datesRes = await app.request(path() + "/series/" + seriesId, { cookie: cookie("alice") });
  expect(datesRes.status).toBe(200);
  const datesJson = meetupSeriesDatesSchema.parse(await datesRes.json());
  const projectedId = datesJson.dates.find(({ id }) => id.startsWith("series:"))?.id;
  if (!projectedId) throw new Error("Expected a projected series date");

  // Invalid suggestion (organizer self-suggestion) must not materialize the projected date.
  expect((await suggest(path() + "/" + projectedId, "host", altSlot)).status).toBe(409);
  expect(app.db.select().from(meetup).where(and(eq(meetup.communityId, communityId), eq(meetup.seriesId, seriesId))).all()).toHaveLength(1);

  // Valid member suggestion materializes the projected date and stores the suggestion.
  const saved = await suggest(path() + "/" + projectedId, "alice", { localStart: "2040-06-23T10:00", utcOffsetMinutes: -240 });
  expect(saved.status).toBe(200);
  const materializedId = meetupWriteResultSchema.parse(await saved.json()).id;
  expect(materializedId).not.toBe(projectedId);
  expect((await details(path() + "/" + materializedId, "host")).timeSuggestions).toEqual({
    role: "organizer", suggestions: [{ authorDisplayName: "alice", startAt: "2040-06-23T14:00:00.000Z" }],
  });
});

it.each(["left", "removed"] as const)("deletes a member's suggestions and those sent to them when they are %s", async (event) => {
  const stored = (id: string) => app.db.select({ memberId: meetupTimeSuggestion.memberId }).from(meetupTimeSuggestion)
    .where(eq(meetupTimeSuggestion.meetupId, id)).all().map((row) => row.memberId).sort();
  const hosted = await propose();
  const elsewhere = await propose(schedule, path(otherId));
  for (const [url, person] of [[hosted.url, "alice"], [hosted.url, "bob"], [elsewhere.url, "alice"]] as const) {
    expect((await suggest(url, person)).status).toBe(200);
  }
  const lifecycle = (person: Person) => app.db.transaction((tx) => {
    meetupMemberLifecycle[event]?.(tx, { communityId, membershipId: member(person) });
  });

  // The author goes: only theirs in this community.
  lifecycle("alice");
  expect(stored(hosted.id)).toEqual([member("bob")]);
  expect(stored(elsewhere.id)).toEqual([otherMembers.get("alice")]);

  // The organizer goes: everything sent to them.
  lifecycle("host");
  expect(stored(hosted.id)).toEqual([]);
  expect(stored(elsewhere.id)).toEqual([otherMembers.get("alice")]);
});
