import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { CommunityWakeups, ScheduledPosts } from "#platform/api";
import type { AutomaticPost, AutomaticPostCommunity, AutomaticPosts, AutomaticPostWithdrawal } from "#platform/api";
import { openFeatureTestApp } from "#platform/api-testing";
import type { FeatureTestApp } from "#platform/api-testing";
import { community } from "#platform/api/schema";
import { AttendanceNotices } from "./attendance-notices.js";
import type { AttendanceChange } from "./attendance-notices.js";
import { meetup, meetupAttendanceSharing, meetupRsvp } from "./schema.js";

// Meetups decides when an attendance notice is due and asks core's AUTOMATIC_POSTS to post or withdraw it. A recording
// implementer stands in for Chat, so these check what Meetups asks and that it settles every due time whatever the answer.
const asked: Array<{ community: AutomaticPostCommunity; post: AutomaticPost }> = [];
const withdrawn: Array<{ communityId: string; which: AutomaticPostWithdrawal }> = [];
let taken = true;
const recording: AutomaticPosts = {
  post: (_tx, community, post) => { asked.push({ community, post }); return taken; },
  withdraw: (_tx, communityId, which) => { withdrawn.push({ communityId, which }); return true; },
  wake: () => undefined,
};

const delayMs = 1_000;
const start = new Date("2030-01-01T12:00:00Z");
const at = (ms: number) => new Date(start.getTime() + ms);
let app: FeatureTestApp;
const wakeups = new CommunityWakeups();
let scheduled: ScheduledPosts;
let notices: AttendanceNotices;

beforeAll(async () => {
  app = await openFeatureTestApp(() => []);
  scheduled = new ScheduledPosts(app.db, recording, wakeups);
  notices = new AttendanceNotices(scheduled, recording, delayMs);
});
afterAll(async () => {
  scheduled.onModuleDestroy();
  await app?.close();
});
beforeEach(() => {
  asked.length = 0;
  withdrawn.length = 0;
  taken = true;
});

/** A community, an organizer, a member who answers, and a proposed Meetup. */
function world(name: string) {
  const communityId = app.createCommunity(app.register(name + "-owner@example.test"), name);
  const organizer = app.join(communityId, app.register(name + "-organizer@example.test"), "Organizer");
  const memberId = app.join(communityId, app.register(name + "-member@example.test"), "Member");
  const meetupId = randomUUID();
  app.db.insert(meetup).values({
    id: meetupId, communityId, organizerId: organizer, createOperationKey: randomUUID(), createFingerprint: randomUUID(), title: "Walk", description: "",
    startAt: new Date("2040-01-15T15:00:00Z"), planningZone: "UTC", durationMinutes: 60, mode: "in-person", location: "Gate", meetingUrl: "",
    status: "proposed", createdAt: start, updatedAt: start,
  }).run();
  return { communityId, memberId, meetupId };
}

/** Saves the member's answer and settles it, as an RSVP does inside its own transaction. */
function answer({ communityId, memberId, meetupId }: ReturnType<typeof world>, reply: "yes" | "no", previousAnswer: AttendanceChange["previousAnswer"], now: Date) {
  return app.db.transaction((tx) => {
    tx.insert(meetupRsvp).values({ communityId, meetupId, memberId, proposalRevision: 1, answer: reply, participationMode: reply === "yes" ? "in-person" : null, version: 1 })
      .onConflictDoUpdate({ target: [meetupRsvp.communityId, meetupRsvp.meetupId, meetupRsvp.proposalRevision, meetupRsvp.memberId], set: { answer: reply } }).run();
    return notices.settle(tx, { communityId, meetupId, memberId, proposalRevision: 1, previousAnswer, answer: reply }, now);
  }, { behavior: "immediate" });
}

const dueOf = ({ communityId, meetupId }: ReturnType<typeof world>) => app.db.select({ due: meetupRsvp.chatNoticeDueAt }).from(meetupRsvp)
  .where(and(eq(meetupRsvp.communityId, communityId), eq(meetupRsvp.meetupId, meetupId))).all().map(({ due }) => due);

it("asks to post a Yes once it comes due, with the member's sharing choice and the community's switches", () => {
  const scene = world("due-yes");
  app.db.insert(meetupAttendanceSharing).values({ communityId: scene.communityId, memberId: scene.memberId, shown: false }).run();
  expect(answer(scene, "yes", null, start)).toEqual({ changed: false, pending: true });
  expect(dueOf(scene)).toEqual([at(delayMs)]);
  expect(scheduled.publishDue(at(delayMs - 1))).toBe(0);
  expect(asked).toEqual([]);
  expect(scheduled.publishDue(at(delayMs))).toBe(1);
  expect(asked).toEqual([{
    community: { id: scene.communityId, featureSwitches: "{}", plan: "standard", featureAvailability: "{}" },
    post: { kind: "meetup-attendance", memberId: scene.memberId, meetupId: scene.meetupId, shared: false },
  }]);
  expect(dueOf(scene)).toEqual([null]);
});

it("settles a due time that the point did not take, so it never posts later", () => {
  const scene = world("not-taken");
  answer(scene, "yes", null, start);
  taken = false;
  expect(scheduled.publishDue(at(delayMs))).toBe(0);
  expect(asked).toHaveLength(1);
  expect(dueOf(scene)).toEqual([null]);
  taken = true;
  expect(scheduled.publishDue(at(10 * delayMs))).toBe(0);
  expect(asked).toHaveLength(1);
});

it("keeps the first due time for a repeated Yes, and asks for nothing for a Yes already saved", () => {
  const scene = world("repeated");
  answer(scene, "yes", null, start);
  expect(answer(scene, "yes", "maybe", at(500))).toEqual({ changed: false, pending: true });
  expect(dueOf(scene)).toEqual([at(delayMs)]);
  scheduled.publishDue(at(delayMs));
  asked.length = 0;
  expect(answer(scene, "yes", "yes", at(2 * delayMs))).toEqual({ changed: false, pending: false });
  expect(dueOf(scene)).toEqual([null]);
});

it("withdraws the member's notice and cancels a pending one when the answer leaves Yes", () => {
  const scene = world("leaves-yes");
  answer(scene, "yes", null, start);
  expect(answer(scene, "no", "yes", at(10))).toEqual({ changed: true, pending: false });
  expect(withdrawn).toEqual([{ communityId: scene.communityId, which: { kind: "meetup-attendance", meetupId: scene.meetupId, memberId: scene.memberId } }]);
  expect(dueOf(scene)).toEqual([null]);
  scheduled.publishDue(at(delayMs));
  expect(asked).toEqual([]);
});

it("withdraws every notice for a Meetup and cancels every pending one when it is rescheduled or cancelled", () => {
  const scene = world("withdraw-all");
  answer(scene, "yes", null, start);
  expect(app.db.transaction((tx) => notices.withdrawAll(tx, scene.communityId, scene.meetupId, at(10)), { behavior: "immediate" })).toBe(true);
  expect(withdrawn).toEqual([{ communityId: scene.communityId, which: { kind: "meetup-attendance", meetupId: scene.meetupId } }]);
  expect(dueOf(scene)).toEqual([null]);
});

it("keeps the notices of members whose Yes carries over, and cancels every pending time on the old proposal", () => {
  const scene = world("withdraw-except");
  answer(scene, "yes", null, start);
  app.db.transaction((tx) => notices.withdrawAll(tx, scene.communityId, scene.meetupId, at(10), [scene.memberId]), { behavior: "immediate" });
  expect(withdrawn).toEqual([{
    communityId: scene.communityId, which: { kind: "meetup-attendance", meetupId: scene.meetupId, exceptMemberIds: [scene.memberId] },
  }]);
  expect(dueOf(scene)).toEqual([null]);
});

it("asks for nothing when Meetups, attendance notices, or Chat is off as it comes due, and settles the due time", () => {
  for (const [name, set] of [
    ["meetups-off", { featureSwitches: '{"meetups":"off"}' }],
    ["notices-off", { featureSwitches: '{"attendance-notices":"off"}' }],
    ["chat-off", { featureSwitches: '{"chat":"off"}' }],
  ] as const) {
    const scene = world(name);
    answer(scene, "yes", null, start);
    app.db.update(community).set(set).where(eq(community.id, scene.communityId)).run();
    expect(scheduled.publishDue(at(delayMs))).toBe(0);
    expect(dueOf(scene)).toEqual([null]);
  }
  expect(asked).toEqual([]);
});
