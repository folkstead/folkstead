import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { memberExtensions } from "#platform/api";
import type { MemberBadgeAsk } from "#platform/api";
import { openFeatureTestApp } from "#platform/api-testing";
import type { FeatureTestApp } from "#platform/api-testing";
import { community, membership } from "#platform/api/schema";
import { sharedMemberProfileSchema } from "#profile-dates/contracts";
import { ProfileDatesModule } from "./profile-dates.module.js";

// What a shared profile composes from badge sources, with a fake: the real feature is tested in apps/api, on the whole app.
let app: FeatureTestApp;
let communityId: string;
let owner = "";
let ownerMembership = "";
let subject = "";
let blocked = "";
const asked: MemberBadgeAsk[] = [];

beforeAll(async () => {
  const extensions = memberExtensions({
    blocks: { blockedWith: (_db, _community, memberId) => new Set(memberId === ownerMembership ? [blocked] : []) },
    badges: [{ feature: "available-to-call", wearers: (_db, ask) => { asked.push(ask); return new Set(ask.subjectIds); } }],
  });
  app = await openFeatureTestApp((db, auth) => [ProfileDatesModule.register(db, auth, extensions)]);
  const ownerAccount = app.register("pb-owner@example.test");
  owner = app.signIn("pb-owner@example.test");
  communityId = app.createCommunity(ownerAccount, "Profile badges");
  ownerMembership = app.db.select({ id: membership.id }).from(membership).where(and(eq(membership.communityId, communityId), eq(membership.accountId, ownerAccount))).get()?.id ?? "";
  subject = app.join(communityId, app.register("pb-subject@example.test"), "Subject");
  blocked = app.join(communityId, app.register("pb-blocked@example.test"), "Blocked");
});
afterAll(async () => app?.close());

const badges = async (membershipId: string) => {
  const response = await app.request("/api/communities/" + communityId + "/members/" + membershipId + "/profile", { cookie: owner });
  expect(response.status).toBe(200);
  return sharedMemberProfileSchema.parse(await response.json()).badges;
};

it("carries no badges, and asks no source, while the badge feature is off", async () => {
  expect(await badges(subject)).toEqual([]);
  expect(asked).toHaveLength(0);
});

it("labels the badge from the feature record when it is on, and omits it for a member the viewer cannot see", async () => {
  app.db.update(community).set({ featureSwitches: JSON.stringify({ "available-to-call": "on" }) }).where(eq(community.id, communityId)).run();
  expect(await badges(subject)).toEqual([{ feature: "available-to-call", label: "Available to call" }]);
  expect(asked).toHaveLength(1);
  expect(asked[0]).toMatchObject({ communityId, viewerId: ownerMembership, subjectIds: [subject] });
  expect(await badges(blocked)).toEqual([]);
  expect(asked).toHaveLength(1);
});
