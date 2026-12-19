import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { CommunityWakeups, ScheduledPosts } from "#platform/api";
import type { AutomaticPost, AutomaticPostCommunity, AutomaticPosts } from "#platform/api";
import { openFeatureTestApp } from "#platform/api-testing";
import type { FeatureTestApp } from "#platform/api-testing";
import { community } from "#platform/api/schema";
import { CelebrationPosts } from "./celebration-posts.js";
import { ProfileCelebrationChanges } from "./profile-celebrations.js";
import {
  profileCelebrationConsent, profileCelebrationSettings, profileDateCelebration, profileDateEntry, profileDateField, profileDateSettings,
} from "./schema.js";

// Profile Dates decides when a celebration is due and asks core's AUTOMATIC_POSTS for the card. A recording implementer stands in
// for Chat, so these check what Profile Dates asks, and that it records each celebration that came due whether or not it was taken.
const asked: Array<{ community: AutomaticPostCommunity; post: AutomaticPost }> = [];
let taken = true;
const recording: AutomaticPosts = {
  post: (_tx, community, post) => { asked.push({ community, post }); return taken; },
  withdraw: () => false,
  wake: () => undefined,
};

let app: FeatureTestApp;
const wakeups = new CommunityWakeups();
let scheduled: ScheduledPosts;
let source: CelebrationPosts;

beforeAll(async () => {
  app = await openFeatureTestApp(() => []);
  scheduled = new ScheduledPosts(app.db, recording, wakeups);
  source = new CelebrationPosts(scheduled, recording, new ProfileCelebrationChanges());
});
afterAll(async () => {
  source.onModuleDestroy();
  scheduled.onModuleDestroy();
  await app?.close();
});
beforeEach(() => {
  asked.length = 0;
  taken = true;
});

/** A community in UTC celebrating a full-date field, with one consenting member whose date is March 2, 2041. */
function world(name: string) {
  const communityId = app.createCommunity(app.register(name + "-owner@example.test"), name);
  const membershipId = app.join(communityId, app.register(name + "-member@example.test"), "Dana");
  const fieldId = randomUUID();
  app.db.insert(profileDateSettings).values({ communityId, revision: 1 }).run();
  app.db.insert(profileDateField).values({ id: fieldId, communityId, name: "Joined", helpText: "", type: "date", format: "full-date", archived: false, position: 0 }).run();
  app.db.update(community).set({ featureSwitches: '{"celebrations":"on"}' }).where(eq(community.id, communityId)).run();
  app.db.insert(profileCelebrationSettings).values({ communityId, fieldId }).run();
  app.db.insert(profileCelebrationConsent).values({ communityId, membershipId, fieldId, consentedAt: new Date() }).run();
  app.db.insert(profileDateEntry).values({ communityId, membershipId, fieldId, value: "2041-03-02", shared: false, version: 1 }).run();
  return { communityId, membershipId, fieldId };
}

const weekOne = new Date("2041-03-09T12:00:00Z");
const marks = (communityId: string) => app.db.select().from(profileDateCelebration).where(eq(profileDateCelebration.communityId, communityId)).all();
const mine = (communityId: string) => asked.filter(({ community: { id } }) => id === communityId);

it("asks for a card when a milestone comes due, records it, and asks once", () => {
  const { communityId, membershipId, fieldId } = world("celebrate-on");
  expect(source.nextDueAt(app.db, weekOne)).toEqual(weekOne);
  scheduled.publishDue(weekOne);
  expect(mine(communityId)).toEqual([{
    community: { id: communityId, featureSwitches: '{"celebrations":"on"}', plan: "standard", featureAvailability: "{}" },
    post: { kind: "celebration", memberId: membershipId, fieldId, startDate: "2041-03-02", day: "2041-03-09", milestone: { unit: "week", count: 1 } },
  }]);
  expect(marks(communityId)).toEqual([{ communityId, membershipId, fieldId, startDate: "2041-03-02", day: "2041-03-09", unit: "week", count: 1 }]);
  scheduled.publishDue(new Date("2041-03-09T20:00:00Z"));
  expect(mine(communityId)).toHaveLength(1);
});

it("records a celebration the point did not take, so it is never asked for again that day or for that milestone", () => {
  const { communityId } = world("celebrate-not-taken");
  taken = false;
  expect(scheduled.publishDue(weekOne)).toBe(0);
  expect(mine(communityId)).toHaveLength(1);
  expect(marks(communityId)).toHaveLength(1);
  taken = true;
  expect(source.nextDueAt(app.db, weekOne)).not.toEqual(weekOne);
  scheduled.publishDue(new Date("2041-03-10T08:00:00Z"));
  expect(mine(communityId)).toHaveLength(1);
  // The next milestone is a new celebration.
  scheduled.publishDue(new Date("2041-03-16T12:00:00Z"));
  expect(mine(communityId).map(({ post }) => post.kind === "celebration" ? post.milestone : null)).toEqual([{ unit: "week", count: 1 }, { unit: "week", count: 2 }]);
});

it("wakes open Home pages in the community it posted to, and nobody when nothing was posted", () => {
  const posted = world("celebrate-wakes");
  const heard: string[] = [];
  const stops = [posted.communityId, "another-community"].map((id) => wakeups.subscribe(id, posted.membershipId, (topic) => { heard.push(id + " " + topic); }));
  scheduled.publishDue(weekOne);
  scheduled.publishDue(new Date("2041-03-09T20:00:00Z"));
  taken = false;
  scheduled.publishDue(new Date("2041-03-16T12:00:00Z"));
  for (const stop of stops) stop();
  expect(heard).toEqual([posted.communityId + " home"]);
});

it("passes the community's own switches, so the implementer can check its feature", () => {
  const { communityId } = world("celebrate-switches");
  app.db.update(community).set({ featureSwitches: '{"chat":"off","celebrations":"on"}' }).where(eq(community.id, communityId)).run();
  taken = false;
  scheduled.publishDue(weekOne);
  expect(mine(communityId).map(({ community: { featureSwitches } }) => featureSwitches)).toEqual(['{"chat":"off","celebrations":"on"}']);
});

it("asks for nothing while Celebrations is off or held back by staff, keeps the field and consent, and celebrates once it is on", () => {
  const { communityId, membershipId, fieldId } = world("celebrate-feature-off");
  for (const [switches, availability] of [['{"celebrations":"off"}', "{}"], ["{}", "{}"], ['{"celebrations":"on"}', '{"celebrations":"unavailable"}']]) {
    app.db.update(community).set({ featureSwitches: switches, featureAvailability: availability }).where(eq(community.id, communityId)).run();
    expect(source.nextDueAt(app.db, weekOne)).not.toEqual(weekOne);
    scheduled.publishDue(weekOne);
    expect(mine(communityId)).toEqual([]);
    expect(marks(communityId)).toEqual([]);
  }
  expect(app.db.select().from(profileCelebrationSettings).where(eq(profileCelebrationSettings.communityId, communityId)).all()).toEqual([{ communityId, fieldId }]);
  expect(app.db.select().from(profileCelebrationConsent).where(eq(profileCelebrationConsent.communityId, communityId)).all())
    .toEqual([expect.objectContaining({ membershipId, fieldId })]);
  app.db.update(community).set({ featureSwitches: '{"celebrations":"on"}', featureAvailability: "{}" }).where(eq(community.id, communityId)).run();
  scheduled.publishDue(weekOne);
  expect(mine(communityId)).toHaveLength(1);
});
