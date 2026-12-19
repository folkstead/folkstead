import { randomUUID } from "node:crypto";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { and, asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { CelebrationMilestone } from "#contracts/chat";
import { meetup } from "#meetups/api";
import { AUTOMATIC_POSTS, quietAutomaticPosts } from "#platform/api";
import type { AutomaticPost, AutomaticPostCommunity, AutomaticPosts } from "#platform/api";
import { openFeatureTestApp } from "#platform/api-testing";
import type { FeatureTestApp } from "#platform/api-testing";
import { community } from "#platform/api/schema";
import { ChatAutomaticPosts } from "./automatic-posts.js";
import { ChatFeedWakeups } from "./feed-changes.js";
import { chatCelebration, chatMessage } from "./schema.js";

let app: FeatureTestApp;
const wakeups = new ChatFeedWakeups();
const posts = new ChatAutomaticPosts(wakeups);

beforeAll(async () => {
  app = await openFeatureTestApp(() => []);
});
afterAll(async () => app?.close());

/** A community with its owner and two members, and a Meetup Alice organized. */
function world(name: string) {
  const ownerId = app.register(name + "-owner@example.test");
  const communityId = app.createCommunity(ownerId, name);
  const alice = app.join(communityId, app.register(name + "-alice@example.test"), "Alice");
  const bob = app.join(communityId, app.register(name + "-bob@example.test"), "Bob");
  const meetupId = randomUUID();
  const now = new Date();
  app.db.insert(meetup).values({
    id: meetupId, communityId, organizerId: alice, createOperationKey: randomUUID(), createFingerprint: randomUUID(), title: "Walk", description: "",
    startAt: new Date("2040-01-15T15:00:00Z"), planningZone: "UTC", durationMinutes: 60, mode: "in-person", location: "Gate", meetingUrl: "",
    status: "proposed", createdAt: now, updatedAt: now,
  }).run();
  return { communityId, alice, bob, meetupId };
}

const row = (communityId: string): AutomaticPostCommunity => {
  const found = app.db.select().from(community).where(eq(community.id, communityId)).get();
  if (!found) throw new Error("Missing community");
  return found;
};
const setSwitches = (communityId: string, switches: string) => app.db.update(community).set({ featureSwitches: switches }).where(eq(community.id, communityId)).run();
const post = (implementer: AutomaticPosts, communityId: string, asked: AutomaticPost) =>
  app.db.transaction((tx) => implementer.post(tx, row(communityId), asked, new Date()), { behavior: "immediate" });
const withdraw = (implementer: AutomaticPosts, communityId: string, meetupId: string, memberId?: string) => app.db.transaction(
  (tx) => implementer.withdraw(tx, communityId, { kind: "meetup-attendance", meetupId, ...(memberId === undefined ? {} : { memberId }) }, new Date()),
  { behavior: "immediate" },
);
const entries = (communityId: string) => app.db.select().from(chatMessage).where(eq(chatMessage.communityId, communityId)).orderBy(asc(chatMessage.sequence)).all();
const celebration = (memberId: string, day: string, milestone: CelebrationMilestone = { unit: "week", count: 1 }): AutomaticPost => ({
  kind: "celebration", memberId, fieldId: "field-1", startDate: "2026-03-02", day, milestone,
});

it("posts each kind once while Chat is on", () => {
  const { communityId, alice, bob, meetupId } = world("posts-on");
  expect(post(posts, communityId, { kind: "member-joined", memberId: bob })).toBe(true);
  expect(post(posts, communityId, { kind: "member-joined", memberId: bob })).toBe(false);
  expect(post(posts, communityId, { kind: "meetup-attendance", memberId: bob, meetupId, shared: false })).toBe(true);
  expect(post(posts, communityId, { kind: "meetup-attendance", memberId: bob, meetupId, shared: false })).toBe(false);
  expect(post(posts, communityId, celebration(alice, "2026-03-09"))).toBe(true);
  // One card per member, field, starting date, and milestone, and one per day.
  expect(post(posts, communityId, celebration(alice, "2026-03-09"))).toBe(false);
  expect(post(posts, communityId, celebration(alice, "2026-03-09", { unit: "month", count: 1 }))).toBe(false);
  expect(entries(communityId).map(({ authorId, noticeKind, noticeShared, cardKind }) => [authorId, noticeKind, noticeShared, cardKind])).toEqual([
    [bob, "member-joined", null, null], [bob, "meetup-attendance", false, null], [alice, null, null, "celebration"],
  ]);
  expect(app.db.select().from(chatCelebration).where(eq(chatCelebration.communityId, communityId)).all()).toHaveLength(1);
});

it("posts nothing while Chat is off or locked, and keeps nothing to post later", () => {
  const { communityId, alice, bob, meetupId } = world("posts-off");
  const asked: AutomaticPost[] = [
    { kind: "member-joined", memberId: bob }, { kind: "meetup-attendance", memberId: bob, meetupId, shared: true }, celebration(alice, "2026-03-09"),
  ];
  setSwitches(communityId, '{"chat":"off"}');
  for (const each of asked) expect(post(posts, communityId, each)).toBe(false);
  setSwitches(communityId, "{}");
  app.db.update(community).set({ featureAvailability: '{"chat":"unavailable"}' }).where(eq(community.id, communityId)).run();
  for (const each of asked) expect(post(posts, communityId, each)).toBe(false);
  app.db.update(community).set({ featureAvailability: "{}" }).where(eq(community.id, communityId)).run();
  expect(entries(communityId)).toEqual([]);
});

it("withdraws one member's notice or every notice for a Meetup, while Chat is off too, and the withdrawal holds when Chat returns", () => {
  const { communityId, alice, bob, meetupId } = world("withdraw");
  const other = world("withdraw-other");
  for (const memberId of [alice, bob]) expect(post(posts, communityId, { kind: "meetup-attendance", memberId, meetupId, shared: true })).toBe(true);
  expect(post(posts, other.communityId, { kind: "meetup-attendance", memberId: other.bob, meetupId: other.meetupId, shared: true })).toBe(true);
  setSwitches(communityId, '{"chat":"off"}');
  expect(withdraw(posts, communityId, meetupId, bob)).toBe(true);
  expect(withdraw(posts, communityId, meetupId, bob)).toBe(false);
  setSwitches(communityId, "{}");
  const live = () => entries(communityId).filter(({ removedAt }) => removedAt === null).map(({ authorId }) => authorId);
  expect(live()).toEqual([alice]);
  expect(withdraw(posts, communityId, meetupId)).toBe(true);
  expect(live()).toEqual([]);
  // A notice withdrawn is gone for good: asking again posts a new one rather than restoring it.
  expect(app.db.select().from(chatMessage).where(and(eq(chatMessage.communityId, communityId), eq(chatMessage.authorId, bob))).all()
    .map(({ removedAt }) => removedAt !== null)).toEqual([true]);
  // Another community's notice is untouched.
  expect(entries(other.communityId).filter(({ removedAt }) => removedAt === null)).toHaveLength(1);
});

it("withdraws a Meetup's notices except for the members named", () => {
  const { communityId, alice, bob, meetupId } = world("withdraw-except");
  for (const memberId of [alice, bob]) expect(post(posts, communityId, { kind: "meetup-attendance", memberId, meetupId, shared: true })).toBe(true);
  const withdrawExcept = (exceptMemberIds: string[]) => app.db.transaction(
    (tx) => posts.withdraw(tx, communityId, { kind: "meetup-attendance", meetupId, exceptMemberIds }, new Date()),
  );
  expect(withdrawExcept([alice, bob])).toBe(false);
  expect(withdrawExcept([alice])).toBe(true);
  expect(entries(communityId).filter(({ removedAt }) => removedAt === null).map(({ authorId }) => authorId)).toEqual([alice]);
});

it("wakes the community's Chat listeners, and no other community's", () => {
  const woken: string[] = [];
  const stop = [wakeups.subscribe("one", "community", () => woken.push("one")), wakeups.subscribe("two", "community", () => woken.push("two"))];
  posts.wake("one");
  for (const unsubscribe of stop) unsubscribe();
  expect(woken).toEqual(["one"]);
});

@Module({ imports: [quietAutomaticPosts()] })
class QuietHost {}

it("posts, withdraws, and wakes nothing by default", async () => {
  const context = await NestFactory.createApplicationContext(QuietHost, { logger: false });
  try {
    const quiet = context.get<symbol, AutomaticPosts>(AUTOMATIC_POSTS);
    const { communityId, alice, bob, meetupId } = world("quiet");
    expect(post(quiet, communityId, { kind: "member-joined", memberId: bob })).toBe(false);
    expect(post(quiet, communityId, { kind: "meetup-attendance", memberId: bob, meetupId, shared: true })).toBe(false);
    expect(post(quiet, communityId, celebration(alice, "2026-03-09"))).toBe(false);
    expect(post(posts, communityId, { kind: "meetup-attendance", memberId: bob, meetupId, shared: true })).toBe(true);
    expect(withdraw(quiet, communityId, meetupId)).toBe(false);
    expect(() => { quiet.wake(communityId); }).not.toThrow();
    expect(entries(communityId).map(({ removedAt }) => removedAt)).toEqual([null]);
  } finally {
    await context.close();
  }
});
