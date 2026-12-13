import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Module } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { communityHomeSchema, communityUnreadTotalsSchema } from "#communities/contracts";
import { communitiesWithArea } from "#platform/api";
import { community as communityTable, membership } from "#platform/api/schema";
import { openFeatureTestApp } from "#platform/api-testing";
import type { FeatureTestApp } from "#platform/api-testing";
import { AREA_SOURCES } from "./area-sources.js";
import type { AreaMember, AreaSource } from "./area-sources.js";
import { CommunitiesModule } from "./communities.module.js";

const calls: { area: string; kind: "home" | "unread"; memberIds: string[] }[] = [];
const memberUnread = new Map<string, number>();
const alwaysUnread = new Map<string, number>();

/** Plain objects stand in for the areas; the real ones are tested with the whole app. */
const sources: AreaSource[] = [
  {
    area: "members",
    home: (_tx, viewer) => { calls.push({ area: "members", kind: "home", memberIds: [viewer.id] }); return { who: viewer.displayName }; },
    unread: (_tx, members) => { calls.push({ area: "members", kind: "unread", memberIds: members.map(({ id }) => id) }); return pick(members, memberUnread); },
  },
  {
    area: "chat",
    home: (_tx, viewer) => ({ chat: viewer.displayName }),
    unread: (_tx, members) => pick(members, alwaysUnread),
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
let aliceId = "";
let bobId = "";
let directoryOn = { id: "", slug: "", membership: "" };
let directoryOff = { id: "", slug: "", membership: "" };
let bobOnly = { id: "", slug: "", membership: "" };

const logos = () => join(tmpdir(), "folkstead-logos-" + randomUUID());
const get = (path: string, cookie = alice) => app.request(path, { cookie });
const totals = async (cookie = alice) => communityUnreadTotalsSchema.parse(await (await get("/api/me/communities/unread", cookie)).json());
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
});

afterAll(async () => {
  await app?.close();
  await quietApp?.close();
});

beforeEach(() => {
  calls.length = 0;
  memberUnread.clear();
  alwaysUnread.clear();
});

it("counts an area only in communities where it is on, and an always-on area everywhere", async () => {
  memberUnread.set(directoryOn.membership, 2);
  memberUnread.set(directoryOff.membership, 5);
  alwaysUnread.set(directoryOn.membership, 1);
  alwaysUnread.set(directoryOff.membership, 4);
  expect(await totals()).toEqual([{ communitySlug: directoryOff.slug, unread: 4 }, { communitySlug: directoryOn.slug, unread: 3 }]);
  const unread = calls.filter(({ kind }) => kind === "unread");
  expect(unread).toHaveLength(1);
  expect(unread[0]?.memberIds).toEqual([directoryOn.membership]);
});

it("keeps totals to the account's own communities, omits zero, and orders by name", async () => {
  memberUnread.set(bobOnly.membership, 7);
  alwaysUnread.set(directoryOn.membership, 1);
  expect(await totals(alice)).toEqual([{ communitySlug: directoryOn.slug, unread: 1 }]);
  expect(await totals(bob)).toEqual([{ communitySlug: bobOnly.slug, unread: 7 }]);
  expect(await totals(outsider)).toEqual([]);
  alwaysUnread.clear();
  memberUnread.clear();
  expect(await totals(alice)).toEqual([]);
});

it("answers 401 to signed-out reads", async () => {
  expect((await app.request("/api/me/communities/unread")).status).toBe(401);
  expect((await app.request(`/api/communities/${directoryOn.id}/home`)).status).toBe(401);
});

it("omits an area from Home where it is off, and lists the others in area order", async () => {
  expect((await home(directoryOn.id)).areas).toEqual([{ id: "chat", data: { chat: "Alice" } }, { id: "members", data: { who: "Alice" } }]);
  expect((await home(directoryOff.id)).areas).toEqual([{ id: "chat", data: { chat: "Alice" } }]);
  expect(calls.filter(({ kind }) => kind === "home").map(({ memberIds }) => memberIds)).toEqual([[directoryOn.membership]]);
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

it("gives empty Home and totals when no source is registered", async () => {
  const ownerId = quietApp.register("areas-quiet@example.test");
  const id = quietApp.createCommunity(ownerId, "Quiet", "Owner");
  const cookie = quietApp.signIn("areas-quiet@example.test");
  expect(await (await quietApp.request(`/api/communities/${id}/home`, { cookie })).json()).toEqual({ areas: [] });
  expect(await (await quietApp.request("/api/me/communities/unread", { cookie })).json()).toEqual([]);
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
      totals: [{ communitySlug: directoryOn.slug, unread: 2 }, { communitySlug: locked.slug, unread: 7 }],
      members: true, found: true,
    });
    calls.length = 0;
    setAvailability('{"members-directory":"unavailable"}');
    const state = await present();
    expect(state.totals).toEqual([{ communitySlug: directoryOn.slug, unread: 2 }, { communitySlug: locked.slug, unread: 1 }]);
    expect(state.members).toBe(false);
    expect(state.found).toBe(false);
    expect(calls.filter(({ kind }) => kind === "home")).toEqual([]);
    expect(calls.filter(({ kind }) => kind === "unread").every(({ memberIds }) => !memberIds.includes(locked.membership))).toBe(true);
    expect(communitiesWithArea(app.db, aliceId, "members")).toEqual([directoryOn.id]);
    setAvailability('{"members-directory":"available"}');
    expect((await present()).members).toBe(true);
    expect((await present()).found).toBe(true);
    expect((await totals()).find(({ communitySlug }) => communitySlug === locked.slug)?.unread).toBe(7);
  } finally {
    setAvailability("{}");
  }
});
