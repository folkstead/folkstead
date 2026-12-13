import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { MemberBadges, MemberLifecycle, MemberVisibility } from "#platform/api";
import type { Database, MemberBadgeAsk, MemberBadgeSource, MemberBlocks, MemberLifecycleSource } from "#platform/api";
import { openFeatureTestApp } from "#platform/api-testing";
import type { FeatureTestApp } from "#platform/api-testing";
import { community as communityTable, membership } from "#platform/api/schema";
import { eq } from "drizzle-orm";

// Core's extension points are composed here with fake features, since no feature library may import another.
let app: FeatureTestApp;
let communityId: string;
let otherCommunityId: string;
const ids = new Map<string, string>();
const id = (name: string) => ids.get(name) ?? "";
const everyone = ["viewer", "ann", "ben", "suspended", "cat"];

const on = JSON.stringify({ "available-to-call": "on" });
const off = "{}";
/** A reader that fails the test if it is used: the proof that something ran no query. */
const unused: Pick<Database, "select"> = { select: () => { throw new Error("A query ran."); } };

function blocking(...pairs: [string, string][]): MemberBlocks & { asked: number } {
  const blocks = {
    asked: 0,
    blockedWith(_db: unknown, community: string, memberId: string) {
      blocks.asked += 1;
      return new Set(community === communityId ? pairs.flatMap(([a, b]) => (id(a) === memberId ? [id(b)] : id(b) === memberId ? [id(a)] : [])) : []);
    },
  };
  return blocks;
}

beforeAll(async () => {
  app = await openFeatureTestApp(() => []);
  const owner = app.register("ext-owner@example.test");
  communityId = app.createCommunity(owner, "Extensions");
  otherCommunityId = app.createCommunity(owner, "Extensions elsewhere");
  for (const name of everyone) ids.set(name, app.join(communityId, app.register("ext-" + name + "@example.test"), name));
  app.db.update(membership).set({ status: "suspended" }).where(eq(membership.id, id("suspended"))).run();
  // Someone who is active only in the other community is not visible in this one.
  ids.set("outsider", app.join(otherCommunityId, app.register("ext-elsewhere@example.test"), "elsewhere"));
});
afterAll(async () => app?.close());

const visible = (blocks: MemberBlocks, viewer: string, ...subjects: string[]) =>
  new MemberVisibility(blocks).visibleIds(app.db, { communityId, viewerId: id(viewer), subjectIds: subjects.map(id) });
const names = (found: Set<string>) => [...found].map((value) => [...ids].find(([, other]) => other === value)?.[0]).sort();

it("sees active members of the community, and the viewer, but not suspended members or members of other communities", () => {
  expect(names(visible(blocking(), "viewer", "viewer", "ann", "suspended", "outsider"))).toEqual(["ann", "viewer"]);
});

it("hides a member with a block in either direction from the viewer only", () => {
  const blocks = blocking(["viewer", "ann"], ["ben", "viewer"]);
  expect(names(visible(blocks, "viewer", "ann", "ben", "viewer", "cat"))).toEqual(["cat", "viewer"]);
  expect(names(visible(blocks, "ann", "viewer", "ben"))).toEqual(["ben"]);
});

it("runs no query for no subjects, and asks the block source only when someone other than the viewer remains", () => {
  const blocks = blocking();
  expect(new MemberVisibility(blocks).visibleIds(unused, { communityId, viewerId: id("viewer"), subjectIds: [] })).toEqual(new Set());
  expect(names(visible(blocks, "viewer", "viewer"))).toEqual(["viewer"]);
  expect(names(visible(blocks, "viewer", "suspended", "outsider"))).toEqual([]);
  expect(blocks.asked).toBe(0);
  visible(blocks, "viewer", "viewer", "ann");
  expect(blocks.asked).toBe(1);
});

function badgeSource(wearing: string[], calls: MemberBadgeAsk[] = []): MemberBadgeSource {
  return { feature: "available-to-call", wearers: (_db, ask) => { calls.push(ask); return new Set(wearing.map(id).filter((member) => ask.subjectIds.includes(member))); } };
}
const now = new Date("2026-12-14T13:00:00Z");
const asking = (subjects: string[]) => ({ viewerId: id("viewer"), subjectIds: subjects.map(id), now });
/** The community's own row, with the owner's choices replaced. */
function community(featureSwitches: string) {
  const row = app.db.select().from(communityTable).where(eq(communityTable.id, communityId)).get();
  if (!row) throw new Error("Missing community");
  return { ...row, featureSwitches };
}

it("asks each source once for the members the viewer can see, and labels the badge from the feature record", () => {
  const calls: MemberBadgeAsk[] = [];
  const badges = new MemberBadges([badgeSource(["viewer", "ann", "ben"], calls)], new MemberVisibility(blocking(["viewer", "ben"])));
  const found = badges.for(app.db, community(on), asking(["viewer", "ann", "ben", "suspended"]));
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({ communityId, viewerId: id("viewer"), now });
  expect(names(new Set(calls[0]?.subjectIds))).toEqual(["ann", "viewer"]);
  expect([...found.keys()].sort()).toEqual([id("ann"), id("viewer")].sort());
  expect(found.get(id("ann"))).toEqual([{ feature: "available-to-call", label: "Available to call" }]);
});

it("skips a source whose feature is off, with no query at all", () => {
  const calls: MemberBadgeAsk[] = [];
  const blocks = blocking();
  const badges = new MemberBadges([badgeSource(["ann"], calls)], new MemberVisibility(blocks));
  expect(badges.for(unused, community(off), asking(["ann"]))).toEqual(new Map());
  expect(badges.for(unused, community(on), asking([]))).toEqual(new Map());
  expect(new MemberBadges([], new MemberVisibility(blocks)).for(unused, community(on), asking(["ann"]))).toEqual(new Map());
  expect(calls).toHaveLength(0);
  expect(blocks.asked).toBe(0);
});

it("skips a source whose feature staff made unavailable, though the owner chose it on, with no query at all", () => {
  const calls: MemberBadgeAsk[] = [];
  const badges = new MemberBadges([badgeSource(["ann"], calls)], new MemberVisibility(blocking()));
  const locked = { ...community(on), featureAvailability: JSON.stringify({ "available-to-call": "unavailable" }) };
  expect(badges.for(unused, locked, asking(["ann"]))).toEqual(new Map());
  expect(calls).toHaveLength(0);
});

it("gives no badges when nobody is visible, without asking the source", () => {
  const calls: MemberBadgeAsk[] = [];
  const badges = new MemberBadges([badgeSource(["suspended"], calls)], new MemberVisibility(blocking()));
  expect(badges.for(app.db, community(on), asking(["suspended"]))).toEqual(new Map());
  expect(calls).toHaveLength(0);
});

it("calls every lifecycle source whether or not its feature is on", () => {
  const events: string[] = [];
  const record = (feature: NonNullable<MemberLifecycleSource["feature"]>, tag: string): MemberLifecycleSource => ({
    feature,
    joined: (_tx, member) => { events.push(tag + " joined " + member.membershipId); },
    suspended: (_tx, member) => { events.push(tag + " suspended " + member.membershipId); },
    left: (_tx, member) => { events.push(tag + " left " + member.membershipId); },
    accountDeleted: (_tx, accountId) => { events.push(tag + " deleted " + accountId); },
  });
  const lifecycle = new MemberLifecycle([record("available-to-call", "a"), record("members-directory", "b")]);
  app.db.transaction((tx) => {
    lifecycle.joined(tx, { communityId, membershipId: "m0" });
    lifecycle.suspended(tx, { communityId, membershipId: "m1" });
    lifecycle.left(tx, { communityId, membershipId: "m2" });
    lifecycle.accountDeleted(tx, "acct");
  });
  expect(events).toEqual(["a joined m0", "b joined m0", "a suspended m1", "b suspended m1", "a left m2", "b left m2", "a deleted acct", "b deleted acct"]);
  vi.restoreAllMocks();
});
