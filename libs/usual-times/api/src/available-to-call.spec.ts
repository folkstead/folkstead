import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { community, membership } from "#platform/api/schema";
import { openFeatureTestApp } from "#platform/api-testing";
import type { FeatureTestApp } from "#platform/api-testing";
import { availableToCallSettingSchema, saveAvailableToCallSchema, saveUsualTimesSchema } from "#usual-times/contracts";
import { accountUsualTimes } from "./schema.js";
import { UsualTimesModule } from "./usual-times.module.js";

let app: FeatureTestApp;
let communityId: string;
let otherCommunityId: string;
const cookies = new Map<string, string>();
const accounts = new Map<string, string>();
const memberships = new Map<string, string>();

const cookie = (name: string) => cookies.get(name) ?? "";
const path = (id: string) => "/api/communities/" + id + "/available-to-call/me";
const get = (name: string, id = communityId) => app.request(path(id), { cookie: cookie(name) });
const put = (name: string, json: object, id = communityId) => app.request(path(id), { method: "PUT", json, cookie: cookie(name) });
const slots = [{ day: "mon", part: "morning" }];
const saveTimes = (name: string, json: object) => app.request("/api/account/usual-times", { method: "PUT", json, cookie: cookie(name) });
const storedZone = (name: string) => app.db.select({ zone: accountUsualTimes.timeZone }).from(accountUsualTimes).where(eq(accountUsualTimes.accountId, accounts.get(name) ?? "")).get()?.zone;
const setting = async (response: Response) => {
  expect(response.status).toBe(200);
  return availableToCallSettingSchema.parse(await response.json());
};

beforeAll(async () => {
  app = await openFeatureTestApp((db, auth) => [UsualTimesModule.register(db, auth)]);
  for (const name of ["owner", "ann", "ben", "cat", "dan", "out", "late"]) {
    const email = "atc-" + name + "@example.test";
    accounts.set(name, app.register(email));
    cookies.set(name, app.signIn(email));
  }
  communityId = app.createCommunity(accounts.get("owner") ?? "", "Call");
  otherCommunityId = app.createCommunity(accounts.get("owner") ?? "", "Call elsewhere");
  const switchOn = (id: string) => app.db.update(community).set({ featureSwitches: JSON.stringify({ "available-to-call": "on" }) }).where(eq(community.id, id)).run();
  switchOn(communityId);
  switchOn(otherCommunityId);
  for (const name of ["ann", "ben", "cat", "dan"]) memberships.set(name, app.join(communityId, accounts.get(name) ?? "", name));
  app.join(otherCommunityId, accounts.get("ann") ?? "", "Ann elsewhere");
  memberships.set("late", app.join(communityId, accounts.get("late") ?? "", "late"));
});
afterAll(async () => app?.close());

it("validates its contracts strictly", () => {
  expect(saveAvailableToCallSchema.safeParse({ on: true, timeZone: "Asia/Kolkata" }).success).toBe(true);
  expect(saveAvailableToCallSchema.safeParse({ on: false }).success).toBe(true);
  for (const bad of [{ on: true, extra: 1 }, { on: true, timeZone: "Not/AZone" }, { on: "yes" }, {}]) expect(saveAvailableToCallSchema.safeParse(bad).success).toBe(false);
  expect(saveUsualTimesSchema.safeParse({ slots: [], timeZone: "America/New_York" }).success).toBe(true);
  expect(saveUsualTimesSchema.safeParse({ slots: [] }).success).toBe(true);
  for (const bad of [{ slots: [], timeZone: "Not/AZone" }, { slots: [], timeZone: 5 }, { slots: [], zone: "UTC" }]) expect(saveUsualTimesSchema.safeParse(bad).success).toBe(false);
  expect(availableToCallSettingSchema.safeParse({ on: true, hasUsualTimes: true, timeZone: "UTC" }).success).toBe(false);
});

it("requires a session and hides the community from everyone but its active members", async () => {
  expect((await app.request(path(communityId))).status).toBe(401);
  expect((await app.request(path(communityId), { method: "PUT", json: { on: false } })).status).toBe(401);
  for (const [name, id] of [["out", communityId], ["ann", randomUUID()], ["ben", otherCommunityId]] as const) {
    for (const response of [await get(name, id), await put(name, { on: false }, id)]) {
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({ code: "COMMUNITY_NOT_FOUND" });
    }
  }
  app.db.update(membership).set({ status: "suspended" }).where(eq(membership.id, memberships.get("late") ?? "")).run();
  expect((await get("late")).status).toBe(404);
  expect((await put("late", { on: false })).status).toBe(404);
});

it("is off by default and turning it on needs a saved grid", async () => {
  expect(await setting(await get("ben"))).toEqual({ on: false, hasUsualTimes: false });
  for (const dismissed of [false, true]) {
    if (dismissed) await app.request("/api/account/usual-times/dismiss", { method: "PUT", cookie: cookie("ben") });
    const refused = await put("ben", { on: true, timeZone: "UTC" });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ code: "USUAL_TIMES_REQUIRED" });
    expect(await setting(await get("ben"))).toEqual({ on: false, hasUsualTimes: false });
  }
  expect(storedZone("ben")).toBeNull();
  expect((await put("ben", { on: true, extra: 1 })).status).toBe(400);
  expect((await put("ben", { on: true, timeZone: "Not/AZone" })).status).toBe(400);
});

it("turns on and off idempotently, always allowing off", async () => {
  expect((await saveTimes("ann", { slots })).status).toBe(200);
  expect(await setting(await get("ann"))).toEqual({ on: false, hasUsualTimes: true });
  for (let repeat = 0; repeat < 2; repeat += 1) expect(await setting(await put("ann", { on: true }))).toEqual({ on: true, hasUsualTimes: true });
  expect(await setting(await get("ann"))).toEqual({ on: true, hasUsualTimes: true });
  // Clearing the grid leaves the switch on, still reachable, and off is still allowed.
  expect((await saveTimes("ann", { slots: [] })).status).toBe(200);
  expect(await setting(await get("ann"))).toEqual({ on: true, hasUsualTimes: false });
  for (let repeat = 0; repeat < 2; repeat += 1) expect(await setting(await put("ann", { on: false }))).toEqual({ on: false, hasUsualTimes: false });
  expect(await setting(await put("ben", { on: false }))).toEqual({ on: false, hasUsualTimes: false });
});

it("keeps each community's switch separate", async () => {
  expect((await saveTimes("ann", { slots })).status).toBe(200);
  expect(await setting(await put("ann", { on: true }))).toEqual({ on: true, hasUsualTimes: true });
  expect(await setting(await get("ann", otherCommunityId))).toEqual({ on: false, hasUsualTimes: true });
  expect(await setting(await put("ann", { on: true }, otherCommunityId))).toEqual({ on: true, hasUsualTimes: true });
  expect(await setting(await put("ann", { on: false }))).toEqual({ on: false, hasUsualTimes: true });
  expect(await setting(await get("ann", otherCommunityId))).toEqual({ on: true, hasUsualTimes: true });
  expect(await setting(await get("cat"))).toEqual({ on: false, hasUsualTimes: false });
});

it("records the device zone when times are saved and when the switch is turned on, without overwriting", async () => {
  expect((await saveTimes("cat", { slots })).status).toBe(200);
  expect(storedZone("cat")).toBeNull();
  await setting(await put("cat", { on: true, timeZone: "Asia/Tokyo" }));
  expect(storedZone("cat")).toBe("Asia/Tokyo");
  await setting(await put("cat", { on: true, timeZone: "Europe/Paris" }));
  expect(storedZone("cat")).toBe("Asia/Tokyo");
  expect((await saveTimes("cat", { slots, timeZone: "Europe/Paris" })).status).toBe(200);
  expect(storedZone("cat")).toBe("Europe/Paris");
  expect((await saveTimes("cat", { slots })).status).toBe(200);
  expect(storedZone("cat")).toBe("Europe/Paris");
  expect((await saveTimes("cat", { slots, timeZone: "Not/AZone" })).status).toBe(400);
  expect(storedZone("cat")).toBe("Europe/Paris");
  // Turning on without a zone leaves a missing zone missing.
  expect((await saveTimes("dan", { slots })).status).toBe(200);
  await setting(await put("dan", { on: true }));
  expect(storedZone("dan")).toBeNull();
});

it("never returns the zone or the usual times", async () => {
  const bodies = [await (await saveTimes("cat", { slots, timeZone: "Europe/Paris" })).text(), await (await put("cat", { on: true, timeZone: "Europe/Paris" })).text(), await (await get("cat")).text()];
  expect(bodies[1]).toBe(JSON.stringify({ on: true, hasUsualTimes: true }));
  for (const body of [bodies[1], bodies[2]]) expect(body).not.toMatch(/Paris|zone|slots|mon|morning/i);
  expect(bodies[0]).not.toMatch(/Paris|zone/i);
});

it("answers 404 for both requests while the feature is off, and keeps the saved choice for when it returns", async () => {
  expect((await saveTimes("dan", { slots })).status).toBe(200);
  expect(await setting(await put("dan", { on: true }))).toEqual({ on: true, hasUsualTimes: true });
  const setSwitches = (mode: "on" | "off") => app.db.update(community).set({ featureSwitches: JSON.stringify({ "available-to-call": mode }) }).where(eq(community.id, communityId)).run();
  try {
    setSwitches("off");
    for (const response of [await get("dan"), await put("dan", { on: false }), await put("dan", { on: true })]) {
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({ code: "COMMUNITY_NOT_FOUND" });
    }
    setSwitches("on");
    expect(await setting(await get("dan"))).toEqual({ on: true, hasUsualTimes: true });
  } finally {
    setSwitches("on");
  }
});
