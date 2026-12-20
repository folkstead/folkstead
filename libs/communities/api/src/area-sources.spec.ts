import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Module } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { communitiesDashboardSchema, communitiesOverviewSchema, communityActivityWindowMs, communityHomeSchema } from "#communities/contracts";
import type { CommunityActivityItem, OverviewContribution } from "#communities/contracts";
import { communitiesWithArea } from "#platform/api";
import { community as communityTable, membership } from "#platform/api/schema";
import { openFeatureTestApp } from "#platform/api-testing";
import type { FeatureTestApp } from "#platform/api-testing";
import { AREA_SOURCES } from "./area-sources.js";
import type { AreaMember, AreaSource } from "./area-sources.js";
import { CommunitiesModule } from "./communities.module.js";

const calls: { area: string; kind: "home" | "unread" | "dashboard" | "overview"; memberIds: string[] }[] = [];
const memberUnread = new Map<string, number>();
const alwaysUnread = new Map<string, number>();
const activity = new Map<string, CommunityActivityItem[]>();
const activityCalls: { area: string; memberId: string; since: Date; limit: number }[] = [];
const recent = (area: string): NonNullable<AreaSource["activity"]> => (_tx, viewer, since, limit) => {
  activityCalls.push({ area, memberId: viewer.id, since, limit });
  return activity.get(area) ?? [];
};

/** A dashboard row for a member; the fake sources use it to show which members they were given. */
function row(member: AreaMember) {
  return {
    communityId: member.communityId, communityName: member.displayName, communitySlug: "community-" + member.communityId,
    communityTheme: "grove" as const, communityHasLogo: false,
  };
}

/** Plain objects stand in for the areas; the real ones are tested with the whole app. */
const sources: AreaSource[] = [
  {
    area: "members",
    home: (_tx, viewer) => { calls.push({ area: "members", kind: "home", memberIds: [viewer.id] }); return { who: viewer.displayName }; },
    unread: (_tx, members) => { calls.push({ area: "members", kind: "unread", memberIds: members.map(({ id }) => id) }); return pick(members, memberUnread); },
    dashboard: (_tx, members) => { calls.push({ area: "members", kind: "dashboard", memberIds: members.map(({ id }) => id) }); return { unreadAnnouncements: members.map(row) }; },
    overview: (_tx, members) => {
      calls.push({ area: "members", kind: "overview", memberIds: members.map(({ id }) => id) });
      return new Map<string, OverviewContribution>([...members.map(({ id }) => [id, { needsReply: 2, nextStartAt: "2040-01-15T10:00:00.000Z" }] as const), ["not-asked-about", { needsReply: 9 }] as const]);
    },
    activity: recent("members"),
  },
  {
    area: "chat",
    home: (_tx, viewer) => ({ chat: viewer.displayName }),
    unread: (_tx, members) => pick(members, alwaysUnread),
    dashboard: (_tx, members) => { calls.push({ area: "chat", kind: "dashboard", memberIds: members.map(({ id }) => id) }); return { unreadCommunityChat: members.map(row) }; },
    activity: recent("chat"),
  },
];

function pick(members: readonly AreaMember[], counts: ReadonlyMap<string, number>) {
  return new Map(members.map(({ id }) => [id, counts.get(id) ?? 0]));
}

@Module({})
class FakeSources {}
function fakeSources(list: readonly AreaSource[]): DynamicModule {
  return { module: FakeSources, providers: [{ provide: AREA_SOURCES, useValue: list }], exports: [AREA_SOURCES] };
}

let app: FeatureTestApp;
let quietApp: FeatureTestApp;
let alice = "";
let bob = "";
let outsider = "";
let carol = "";
let carolId = "";
let carolMembership = "";
let aliceId = "";
let bobId = "";
let directoryOn = { id: "", slug: "", membership: "" };
let directoryOff = { id: "", slug: "", membership: "" };
let bobOnly = { id: "", slug: "", membership: "" };

const logos = () => join(tmpdir(), "folkstead-logos-" + randomUUID());
const get = (path: string, cookie = alice) => app.request(path, { cookie });
const overview = async (cookie = alice) => communitiesOverviewSchema.parse(await (await get("/api/me/communities/overview", cookie)).json());
const totals = async (cookie = alice) => (await overview(cookie))
  .filter(({ unread }) => unread > 0).map(({ communityId, unread }) => ({ communityId, unread }));
const home = async (id: string, cookie = alice) => communityHomeSchema.parse(await (await get(`/api/communities/${id}/home`, cookie)).json());

function community(name: string, owner: string, member: string, displayName: string) {
  const id = app.createCommunity(owner, name, "Owner");
  return { id, slug: "community-" + id, membership: app.join(id, member, displayName) };
}

beforeAll(async () => {
  app = await openFeatureTestApp((db, auth) => [CommunitiesModule.register(db, auth, logos(), fakeSources(sources))]);
  quietApp = await openFeatureTestApp((db, auth) => [CommunitiesModule.register(db, auth, logos())]);
  aliceId = app.register("areas-alice@example.test");
  bobId = app.register("areas-bob@example.test");
  app.register("areas-outsider@example.test");
  alice = app.signIn("areas-alice@example.test");
  bob = app.signIn("areas-bob@example.test");
  outsider = app.signIn("areas-outsider@example.test");
  const ownerId = app.register("areas-owner@example.test");
  directoryOn = community("Beta on", ownerId, aliceId, "Alice");
  directoryOff = community("alpha off", ownerId, aliceId, "Alice");
  bobOnly = community("Gamma", ownerId, bobId, "Bob");
  const off = await app.request(`/api/communities/${directoryOff.id}/features/members-directory`, {
    method: "PATCH", cookie: app.signIn("areas-owner@example.test"), json: { mode: "off", expectedMode: "on" },
  });
  expect(off.status).toBe(200);
  carolId = app.register("areas-carol@example.test");
  carol = app.signIn("areas-carol@example.test");
  carolMembership = app.join(directoryOff.id, carolId, "Carol");
});

afterAll(async () => {
  await app?.close();
  await quietApp?.close();
});

beforeEach(() => {
  calls.length = 0;
  activityCalls.length = 0;
  activity.clear();
  memberUnread.clear();
  alwaysUnread.clear();
});

it("counts an area only in communities where it is on, and an always-on area everywhere", async () => {
  memberUnread.set(directoryOn.membership, 2);
  memberUnread.set(directoryOff.membership, 5);
  alwaysUnread.set(directoryOn.membership, 1);
  alwaysUnread.set(directoryOff.membership, 4);
  expect(await totals()).toEqual([{ communityId: directoryOff.id, unread: 4 }, { communityId: directoryOn.id, unread: 3 }]);
  const unread = calls.filter(({ kind }) => kind === "unread");
  expect(unread).toHaveLength(1);
  expect(unread[0]?.memberIds).toEqual([directoryOn.membership]);
});

it("keeps unread counts to the account's own active communities", async () => {
  memberUnread.set(bobOnly.membership, 7);
  alwaysUnread.set(directoryOn.membership, 1);
  expect(await totals(alice)).toEqual([{ communityId: directoryOn.id, unread: 1 }]);
  expect(await totals(bob)).toEqual([{ communityId: bobOnly.id, unread: 7 }]);
  expect(await totals(outsider)).toEqual([]);
  alwaysUnread.clear();
  memberUnread.clear();
  expect(await totals(alice)).toEqual([]);
});

it("gives one overview row for each active community, from the areas that are on there and nothing else", async () => {
  memberUnread.set(directoryOn.membership, 2);
  memberUnread.set(directoryOff.membership, 5);
  alwaysUnread.set(directoryOn.membership, 1);
  memberUnread.set(bobOnly.membership, 7);
  const off = { communityId: directoryOff.id, unread: 0, needsReply: 0, nextStartAt: null };
  const on = { communityId: directoryOn.id, unread: 3, needsReply: 2, nextStartAt: "2040-01-15T10:00:00.000Z" };
  expect(await overview()).toEqual([off, on]);
  expect(calls.filter(({ kind }) => kind === "overview")).toEqual([{ area: "members", kind: "overview", memberIds: [directoryOn.membership] }]);
  expect((await overview(bob)).map(({ communityId }) => communityId)).toEqual([bobOnly.id]);
  calls.length = 0;
  expect(await overview(carol)).toEqual([off]);
  expect(await overview(outsider)).toEqual([]);
  expect(calls).toEqual([]);
  for (const status of ["suspended", "revoked"] as const) {
    app.db.update(membership).set({ status }).where(eq(membership.id, directoryOn.membership)).run();
    try {
      expect(await overview(), status).toEqual([off]);
    } finally {
      app.db.update(membership).set({ status: "active" }).where(eq(membership.id, directoryOn.membership)).run();
    }
  }
  expect((await app.request("/api/me/communities/overview")).status).toBe(401);
});

const dashboard = async (cookie = alice) => communitiesDashboardSchema.parse(await (await get("/api/me/communities/dashboard", cookie)).json());
const dashboardCalls = () => calls.filter(({ kind }) => kind === "dashboard");

it("merges what each area contributes into one dashboard response, giving each area only its communities in name order", async () => {
  const page = await dashboard();
  expect(page.hasCommunities).toBe(true);
  expect(page.upcoming).toEqual([]);
  expect(page.needsReply).toEqual([]);
  // Names sort case-insensitively: "alpha off" before "Beta on".
  expect(page.unreadAnnouncements.map(({ communityId }) => communityId)).toEqual([directoryOn.id]);
  expect(page.unreadCommunityChat.map(({ communityId }) => communityId)).toEqual([directoryOff.id, directoryOn.id]);
  expect(dashboardCalls()).toEqual([
    { area: "members", kind: "dashboard", memberIds: [directoryOn.membership] },
    { area: "chat", kind: "dashboard", memberIds: [directoryOff.membership, directoryOn.membership] },
  ]);
});

it("does not call an area that is on in none of the account's communities", async () => {
  const page = await dashboard(carol);
  expect(page).toEqual({
    hasCommunities: true, upcoming: [], upcomingTotal: 0, needsReply: [], needsReplyTotal: 0, unreadAnnouncements: [],
    unreadCommunityChat: [expect.objectContaining({ communityId: directoryOff.id })],
  });
  expect(dashboardCalls()).toEqual([{ area: "chat", kind: "dashboard", memberIds: [carolMembership] }]);
});

it("gives an account with no communities an empty dashboard without calling any area", async () => {
  expect(await dashboard(outsider)).toEqual({ hasCommunities: false, upcoming: [], upcomingTotal: 0, needsReply: [], needsReplyTotal: 0, unreadAnnouncements: [], unreadCommunityChat: [] });
  expect(calls).toEqual([]);
});

it("keeps to the account's own communities, never passing another account's memberships", async () => {
  expect((await dashboard(bob)).unreadCommunityChat.map(({ communityId }) => communityId)).toEqual([bobOnly.id]);
  expect(dashboardCalls()).toEqual([
    { area: "members", kind: "dashboard", memberIds: [bobOnly.membership] },
    { area: "chat", kind: "dashboard", memberIds: [bobOnly.membership] },
  ]);
});

it("passes no suspended or former membership to any area", async () => {
  for (const status of ["suspended", "revoked"] as const) {
    app.db.update(membership).set({ status }).where(eq(membership.id, directoryOn.membership)).run();
    try {
      calls.length = 0;
      const page = await dashboard();
      expect(page.unreadAnnouncements).toEqual([]);
      expect(page.unreadCommunityChat.map(({ communityId }) => communityId)).toEqual([directoryOff.id]);
      expect(dashboardCalls().flatMap(({ memberIds }) => memberIds)).toEqual([directoryOff.membership]);
    } finally {
      app.db.update(membership).set({ status: "active" }).where(eq(membership.id, directoryOn.membership)).run();
    }
  }
  calls.length = 0;
  app.db.update(membership).set({ status: "revoked" }).where(eq(membership.accountId, carolId)).run();
  try {
    expect(await dashboard(carol)).toEqual({ hasCommunities: false, upcoming: [], upcomingTotal: 0, needsReply: [], needsReplyTotal: 0, unreadAnnouncements: [], unreadCommunityChat: [] });
    expect(calls).toEqual([]);
  } finally {
    app.db.update(membership).set({ status: "active" }).where(eq(membership.accountId, carolId)).run();
  }
});

it("answers 401 to signed-out reads", async () => {
  expect((await app.request("/api/me/communities/dashboard")).status).toBe(401);
  expect((await app.request("/api/me/communities/overview")).status).toBe(401);
  expect((await app.request(`/api/communities/${directoryOn.id}/home`)).status).toBe(401);
});

it("omits an area from Home where it is off, and lists the others in area order", async () => {
  expect((await home(directoryOn.id)).areas).toEqual([{ id: "chat", data: { chat: "Alice" } }, { id: "members", data: { who: "Alice" } }]);
  expect((await home(directoryOff.id)).areas).toEqual([{ id: "chat", data: { chat: "Alice" } }]);
  expect(calls.filter(({ kind }) => kind === "home").map(({ memberIds }) => memberIds)).toEqual([[directoryOn.membership]]);
});

it("merges each enabled area's recent activity, newest first with ties broken by key, and keeps 30", async () => {
  const item = (key: string, createdAt: string) => ({ kind: "meetup" as const, key, createdAt, meetupId: randomUUID(), title: key });
  const at = "2026-01-02T00:00:00.000Z";
  activity.set("members", [item("b", at), item("newest", "2026-01-03T00:00:00.000Z"), ...Array.from({ length: 28 }, (_, index) => item("old-" + index, "2026-01-01T00:00:00.000Z"))]);
  activity.set("chat", [item("c", at), item("a", at)]);
  const merged = (await home(directoryOn.id)).recentActivity.map(({ key }) => key);
  expect(merged).toHaveLength(30);
  expect(merged.slice(0, 4)).toEqual(["newest", "c", "b", "a"]);
  // An area that is off is not asked.
  expect((await home(directoryOff.id)).recentActivity.map(({ key }) => key)).toEqual(["c", "a"]);
  expect(activityCalls.map(({ area, memberId }) => ({ area, memberId }))).toEqual([
    { area: "chat", memberId: directoryOn.membership }, { area: "members", memberId: directoryOn.membership }, { area: "chat", memberId: directoryOff.membership },
  ]);
  for (const { since, limit } of activityCalls) {
    expect(limit).toBe(30);
    expect(Math.abs(Date.now() - since.getTime() - communityActivityWindowMs)).toBeLessThan(60_000);
  }
});

it("answers 404 to a non-member of the community, like the other member routes", async () => {
  for (const cookie of [outsider, bob]) {
    const response = await get(`/api/communities/${directoryOn.id}/home`, cookie);
    expect(response.status).toBe(404);
    expect(await response.json()).toHaveProperty("code", "COMMUNITY_NOT_FOUND");
  }
  expect((await get(`/api/communities/${randomUUID()}/home`)).status).toBe(404);
  expect(calls).toEqual([]);
});

it("gives empty Home and a zero unread count when no source is registered", async () => {
  const ownerId = quietApp.register("areas-quiet@example.test");
  const id = quietApp.createCommunity(ownerId, "Quiet", "Owner");
  const cookie = quietApp.signIn("areas-quiet@example.test");
  expect(await (await quietApp.request(`/api/communities/${id}/home`, { cookie })).json()).toEqual({ areas: [], recentActivity: [] });
  expect(await (await quietApp.request("/api/me/communities/overview", { cookie })).json()).toEqual([{ communityId: id, unread: 0, needsReply: 0, nextStartAt: null }]);
});

it("finds the communities where an area is on, among active memberships only", () => {
  expect(communitiesWithArea(app.db, aliceId, "members")).toEqual([directoryOn.id]);
  expect(communitiesWithArea(app.db, aliceId, "chat").sort()).toEqual([directoryOn.id, directoryOff.id].sort());
  expect(communitiesWithArea(app.db, randomUUID(), "chat")).toEqual([]);
  expect(app.db.transaction((tx) => communitiesWithArea(tx, bobId, "members"))).toEqual([bobOnly.id]);
  app.db.update(membership).set({ status: "revoked" }).where(eq(membership.id, directoryOn.membership)).run();
  try {
    expect(communitiesWithArea(app.db, aliceId, "members")).toEqual([]);
    expect(communitiesWithArea(app.db, aliceId, "chat")).toEqual([directoryOff.id]);
  } finally {
    app.db.update(membership).set({ status: "active" }).where(eq(membership.id, directoryOn.membership)).run();
  }
});

it("treats an area that staff locked like one its owner turned off, and restores it when made available again", async () => {
  const locked = community("Delta locked", app.register("areas-locker@example.test"), aliceId, "Alice");
  const setAvailability = (value: string) => app.db.update(communityTable).set({ featureAvailability: value }).where(eq(communityTable.id, locked.id)).run();
  memberUnread.set(locked.membership, 6);
  alwaysUnread.set(locked.membership, 1);
  memberUnread.set(directoryOn.membership, 2);
  const present = async () => ({
    totals: await totals(),
    members: (await home(locked.id)).areas.some(({ id }) => id === "members"),
    found: communitiesWithArea(app.db, aliceId, "members").includes(locked.id),
  });
  try {
    expect(await present()).toEqual({
      totals: [{ communityId: directoryOn.id, unread: 2 }, { communityId: locked.id, unread: 7 }],
      members: true, found: true,
    });
    calls.length = 0;
    setAvailability('{"members-directory":"unavailable"}');
    const state = await present();
    expect(state.totals).toEqual([{ communityId: directoryOn.id, unread: 2 }, { communityId: locked.id, unread: 1 }]);
    expect(state.members).toBe(false);
    expect(state.found).toBe(false);
    expect(calls.filter(({ kind }) => kind === "home")).toEqual([]);
    expect(calls.filter(({ kind }) => kind === "unread").every(({ memberIds }) => !memberIds.includes(locked.membership))).toBe(true);
    expect(communitiesWithArea(app.db, aliceId, "members")).toEqual([directoryOn.id]);
    setAvailability('{"members-directory":"available"}');
    expect((await present()).members).toBe(true);
    expect((await present()).found).toBe(true);
    expect((await totals()).find(({ communityId }) => communityId === locked.id)?.unread).toBe(7);
  } finally {
    setAvailability("{}");
  }
});
