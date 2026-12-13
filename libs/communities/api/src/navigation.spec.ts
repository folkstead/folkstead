import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { communityTabs } from "#contracts/areas";
import { communitiesSchema, communitySchema } from "#contracts/community";
import { community } from "#platform/api";
import { openFeatureTestApp } from "#platform/api-testing";
import type { FeatureTestApp } from "#platform/api-testing";
import { CommunitiesModule } from "./communities.module.js";

let app: FeatureTestApp;
let owner = "";
let member = "";
let outsider = "";
let ownerId = "";
let communityId = "";
let slug = "";

const change = (json: object, id = communityId, cookie = owner) =>
  app.request("/api/communities/" + id + "/settings/navigation", { method: "PATCH", cookie, json });
const stored = (id = communityId) => app.db.select({ value: community.tabOrder }).from(community).where(eq(community.id, id)).get()?.value;
const summary = async (cookie = owner, id = slug) => communitySchema.parse(await (await app.request("/api/communities/" + id, { cookie })).json());
const shown = async (cookie = owner) => communityTabs(await summary(cookie)).map(({ area }) => area);
const switchDirectory = (mode: "on" | "off", expectedMode: "on" | "off") =>
  app.request("/api/communities/" + communityId + "/features/members-directory", { method: "PATCH", cookie: owner, json: { mode, expectedMode } });
const movable = ["meetups", "chat", "discussions", "members", "profile"];
const reorder = ["profile", "chat", "meetups", "discussions", "members"];

beforeAll(async () => {
  app = await openFeatureTestApp((db, auth) => [CommunitiesModule.register(db, auth, join(tmpdir(), "folkstead-logos-" + randomUUID()))]);
  ownerId = app.register("nav-owner@example.test");
  const memberId = app.register("nav-member@example.test");
  app.register("nav-outsider@example.test");
  owner = app.signIn("nav-owner@example.test");
  member = app.signIn("nav-member@example.test");
  outsider = app.signIn("nav-outsider@example.test");
  communityId = app.createCommunity(ownerId, "Navigation", "Organizer");
  slug = "community-" + communityId;
  app.join(communityId, memberId, "Member");
});

afterAll(async () => app?.close());

it("carries an empty tab order by default, from both reads", async () => {
  const list = communitiesSchema.parse(await (await app.request("/api/me/communities", { cookie: owner })).json());
  expect(list.find(({ id }) => id === communityId)?.tabOrder).toEqual([]);
  expect((await summary(member)).tabOrder).toEqual([]);
  expect(stored()).toBe("[]");
});

it("lets only the owner change the order", async () => {
  const body = { order: reorder, expectedOrder: movable };
  for (const cookie of [member, outsider]) {
    const attempt = await change(body, communityId, cookie);
    expect(attempt.status).toBe(404);
    expect(await attempt.json()).toHaveProperty("code", "COMMUNITY_NOT_FOUND");
  }
  expect((await change(body, communityId, "")).status).toBe(401);
  expect(stored()).toBe("[]");
});

it("rejects a bad body with 400 and stores nothing", async () => {
  const bodies = [
    { order: ["chat", "chat"], expectedOrder: movable },
    { order: ["retired"], expectedOrder: movable },
    { order: ["home"], expectedOrder: movable },
    { order: ["admin"], expectedOrder: movable },
    { order: movable, expectedOrder: ["home", ...movable] },
    { order: movable },
    { order: movable, expectedOrder: movable, extra: 1 },
    {},
  ];
  for (const body of bodies) expect((await change(body)).status).toBe(400);
  expect(stored()).toBe("[]");
});

it("stores a write and shows it to the owner and to a member", async () => {
  const response = await change({ order: reorder, expectedOrder: movable });
  expect(response.status).toBe(200);
  expect(communitySchema.parse(await response.json()).tabOrder).toEqual(reorder);
  expect(stored()).toBe(JSON.stringify(reorder));
  expect((await summary(member)).tabOrder).toEqual(reorder);
  expect(await shown(owner)).toEqual(["home", ...reorder, "admin"]);
  expect(await shown(member)).toEqual(["home", ...reorder]);
});

it("rejects a stale write and accepts a retried one", async () => {
  const stale = await change({ order: movable, expectedOrder: ["chat", "meetups", "discussions", "members", "profile"] });
  expect(stale.status).toBe(409);
  expect(await stale.json()).toHaveProperty("code", "COMMUNITY_SETTINGS_CONFLICT");
  expect(stored()).toBe(JSON.stringify(reorder));
  const retry = await change({ order: reorder, expectedOrder: movable });
  expect(retry.status).toBe(200);
  expect(stored()).toBe(JSON.stringify(reorder));
  expect((await change({ order: movable, expectedOrder: reorder })).status).toBe(200);
  expect(stored()).toBe(JSON.stringify(movable));
});

it("keeps each community's order to itself", async () => {
  const otherId = app.createCommunity(ownerId, "Navigation other", "Organizer");
  const secondAccount = app.register("nav-other-owner@example.test");
  const secondOwner = app.signIn("nav-other-owner@example.test");
  const third = app.createCommunity(secondAccount, "Navigation third", "Founder");
  app.join(third, ownerId, "Visitor");
  const before = stored();
  expect((await change({ order: reorder, expectedOrder: movable }, otherId)).status).toBe(200);
  expect((await change({ order: reorder, expectedOrder: movable }, third)).status).toBe(404);
  expect((await change({ order: reorder, expectedOrder: movable }, communityId, secondOwner)).status).toBe(404);
  expect(stored(otherId)).toBe(JSON.stringify(reorder));
  expect(stored(third)).toBe("[]");
  expect(stored()).toBe(before);
  expect((await summary(owner, "community-" + communityId)).tabOrder).toEqual(JSON.parse(before ?? "[]"));
  expect((await summary(secondOwner, "community-" + third)).tabOrder).toEqual([]);
});

it("puts an area turned on later at the end, and conflicts with an order read before the switch", async () => {
  app.db.update(community).set({ tabOrder: "[]" }).where(eq(community.id, communityId)).run();
  expect((await switchDirectory("off", "on")).status).toBe(200);
  const withoutMembers = movable.filter((area) => area !== "members");
  const arranged = ["profile", "chat", "meetups", "discussions"];
  expect(await shown()).toEqual(["home", ...withoutMembers, "admin"]);
  expect((await change({ order: arranged, expectedOrder: withoutMembers })).status).toBe(200);
  expect(stored()).toBe(JSON.stringify(arranged));
  expect((await switchDirectory("on", "off")).status).toBe(200);
  const next = await summary();
  expect(communityTabs(next).map(({ area }) => area)).toEqual(["home", ...arranged, "members", "admin"]);
  // The page that loaded before the switch still expects the shorter list.
  const stale = await change({ order: ["chat", "profile", "meetups", "discussions"], expectedOrder: arranged });
  expect(stale.status).toBe(409);
  expect(stored()).toBe(JSON.stringify(arranged));
});

it("treats damaged stored text as an order that cannot break the payload", async () => {
  app.db.update(community).set({ tabOrder: "not json" }).where(eq(community.id, communityId)).run();
  expect((await summary()).tabOrder).toEqual([]);
  expect(await shown()).toEqual(["home", ...movable, "admin"]);
  app.db.update(community).set({ tabOrder: '["retired","chat","chat","home"]' }).where(eq(community.id, communityId)).run();
  expect((await summary(member)).tabOrder).toEqual(["chat"]);
  expect(await shown(member)).toEqual(["home", "chat", "meetups", "discussions", "members", "profile"]);
  app.db.update(community).set({ tabOrder: "{}" }).where(eq(community.id, communityId)).run();
  expect((await summary()).tabOrder).toEqual([]);
});
