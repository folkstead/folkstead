import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { communitiesSchema, communitySchema } from "#contracts/community";
import { featureSettingSchema, featureSettingsSchema } from "#contracts/features";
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

const path = (id = communityId, feature = "") => "/api/communities/" + id + "/features" + (feature && "/" + feature);
const read = (id = communityId, cookie = owner) => app.request(path(id), { cookie });
const change = (json: object, id = communityId, cookie = owner, feature = "members-directory") =>
  app.request(path(id, feature), { method: "PATCH", cookie, json });
const directory = { id: "members-directory" };
const availableToCall = { id: "available-to-call", mode: "off" };
const meetupIds = ["meetups", "find-a-time", "meetup-feedback", "meetup-photos", "attendee-names"];
// Chat and its sub-features that are on by default.
const chatIds = ["chat", "announcements", "direct-messages", "direct-message-photos", "chat-photos", "join-notices", "attendance-notices"];
const discussions = [
  { id: "discussions", mode: "on" }, { id: "discussion-photos", mode: "on" }, ...[...meetupIds, ...chatIds].map((id) => ({ id, mode: "on" })),
  { id: "celebrations", mode: "off" }, { id: "daily-tip", mode: "off" }, { id: "daily-roundup", mode: "off" },
];
const rest = ["discussions", "discussion-photos", ...meetupIds, ...chatIds];
const all = ["members-directory", ...rest];
const stored = () => app.db.select({ value: community.featureSwitches }).from(community).where(eq(community.id, communityId)).get()?.value;

beforeAll(async () => {
  app = await openFeatureTestApp((db, auth) => [CommunitiesModule.register(db, auth, join(tmpdir(), "folkstead-logos-" + randomUUID()))]);
  ownerId = app.register("features-owner@example.test");
  const memberId = app.register("features-member@example.test");
  app.register("features-outsider@example.test");
  owner = app.signIn("features-owner@example.test");
  member = app.signIn("features-member@example.test");
  outsider = app.signIn("features-outsider@example.test");
  communityId = app.createCommunity(ownerId, "Features", "Organizer");
  slug = "community-" + communityId;
  app.join(communityId, memberId, "Member");
});

afterAll(async () => app?.close());

it("lists the Members Directory in the community payload by default, from both reads", async () => {
  const list = communitiesSchema.parse(await (await app.request("/api/me/communities", { cookie: owner })).json());
  expect(list.find(({ id }) => id === communityId)?.features).toEqual(all);
  const summary = communitySchema.parse(await (await app.request("/api/communities/" + slug, { cookie: member })).json());
  expect(summary.features).toEqual(all);
});

it("lets only the owner read and change feature settings", async () => {
  expect(await (await read()).json()).toEqual({ features: [{ ...directory, mode: "on" }, availableToCall, ...discussions] });
  expect(featureSettingsSchema.safeParse(await (await read()).json()).success).toBe(true);
  const body = { mode: "off", expectedMode: "on" };
  for (const cookie of [member, outsider]) {
    expect((await read(communityId, cookie)).status).toBe(404);
    const attempt = await change(body, communityId, cookie);
    expect(attempt.status).toBe(404);
    expect(await attempt.json()).toHaveProperty("code", "COMMUNITY_NOT_FOUND");
  }
  expect((await read(communityId, "")).status).toBe(401);
  expect((await change(body, communityId, "")).status).toBe(401);
  expect(stored()).toBe("{}");
});

it("switches the directory off and on, and the payload follows", async () => {
  const off = await change({ mode: "off", expectedMode: "on" });
  expect(off.status).toBe(200);
  expect(featureSettingSchema.parse(await off.json())).toEqual({ ...directory, mode: "off" });
  expect(stored()).toBe('{"members-directory":"off"}');
  expect(await (await read()).json()).toEqual({ features: [{ ...directory, mode: "off" }, availableToCall, ...discussions] });
  for (const cookie of [owner, member]) {
    expect(communitySchema.parse(await (await app.request("/api/communities/" + slug, { cookie })).json()).features).toEqual(rest);
  }
  const on = await change({ mode: "on", expectedMode: "off" });
  expect(await on.json()).toEqual({ ...directory, mode: "on" });
  expect(communitySchema.parse(await (await app.request("/api/communities/" + slug, { cookie: member })).json()).features).toEqual(all);
});

it("rejects a stale write and accepts a retried one", async () => {
  expect((await change({ mode: "off", expectedMode: "on" })).status).toBe(200);
  expect((await change({ mode: "off", expectedMode: "on" })).status).toBe(200);
  const stale = await change({ mode: "on", expectedMode: "on" });
  expect(stale.status).toBe(409);
  expect(await stale.json()).toHaveProperty("code", "COMMUNITY_SETTINGS_CONFLICT");
  expect(stored()).toBe('{"members-directory":"off"}');
  expect((await change({ mode: "on", expectedMode: "off" })).status).toBe(200);
});

it("answers 404 for an unknown feature and 400 for a bad body", async () => {
  const before = stored();
  const unknown = await change({ mode: "off", expectedMode: "on" }, communityId, owner, "retired");
  expect(unknown.status).toBe(404);
  expect(await unknown.json()).toHaveProperty("code", "COMMUNITY_NOT_FOUND");
  expect((await change({ mode: "off", expectedMode: "on" }, communityId, member, "retired")).status).toBe(404);
  for (const body of [{ mode: "maybe", expectedMode: "on" }, { mode: "off" }, { mode: "off", expectedMode: "on", extra: 1 }, {}]) {
    expect((await change(body)).status).toBe(400);
  }
  expect(stored()).toBe(before);
});

it("keeps each community's switches to itself, including for an account in both", async () => {
  const otherId = app.createCommunity(ownerId, "Features other", "Organizer");
  const second = app.register("features-other-owner@example.test");
  const secondOwner = app.signIn("features-other-owner@example.test");
  const third = app.createCommunity(second, "Features third", "Founder");
  app.join(third, ownerId, "Visitor");
  const body = { mode: "off", expectedMode: "on" };
  expect((await change(body, otherId)).status).toBe(200);
  expect((await change(body, third)).status).toBe(404);
  expect((await change(body, communityId, secondOwner)).status).toBe(404);
  const features = async (id: string, cookie = owner) =>
    communitySchema.parse(await (await app.request("/api/communities/community-" + id, { cookie })).json()).features;
  expect(await features(otherId)).toEqual(rest);
  expect(await features(communityId)).toEqual(all);
  expect(await features(third)).toEqual(all);
  expect((await change(body, third, secondOwner)).status).toBe(200);
  expect(await features(third, secondOwner)).toEqual(rest);
  expect(await features(otherId)).toEqual(rest);
  expect(await features(communityId)).toEqual(all);
});

it("treats damaged stored switches as the defaults", async () => {
  app.db.update(community).set({ featureSwitches: "not json" }).where(eq(community.id, communityId)).run();
  expect(communitySchema.parse(await (await app.request("/api/communities/" + slug, { cookie: owner })).json()).features).toEqual(all);
  app.db.update(community).set({ featureSwitches: '{"retired":"off","members-directory":"off"}' }).where(eq(community.id, communityId)).run();
  expect(communitySchema.parse(await (await app.request("/api/communities/" + slug, { cookie: owner })).json()).features).toEqual(rest);
  expect(await (await read()).json()).toEqual({ features: [{ ...directory, mode: "off" }, availableToCall, ...discussions] });
  app.db.update(community).set({ featureSwitches: "{}" }).where(eq(community.id, communityId)).run();
});
