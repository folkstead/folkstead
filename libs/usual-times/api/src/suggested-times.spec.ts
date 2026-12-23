import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { membership, user } from "#platform/api";
import { community } from "#platform/api/schema";
import { openFeatureTestApp } from "#platform/api-testing";
import type { FeatureTestApp } from "#platform/api-testing";
import { suggestedTimesLimit, suggestedTimesSchema, windowFitSchema } from "#usual-times/contracts";
import type { UsualTimeSlot } from "#usual-times/contracts";
import { accountUsualTimes } from "./schema.js";
import { UsualTimesModule } from "./usual-times.module.js";

let app: FeatureTestApp;
const cookies = new Map<string, string>();
const ids = new Map<string, string>();

const slot = (day: UsualTimeSlot["day"], part: UsualTimeSlot["part"]): UsualTimeSlot => ({ day, part });

function createCommunity(ownerName: string, name: string) {
  return app.createCommunity(accountOf(ownerName), name);
}

function cookie(name: string) {
  const value = cookies.get(name);
  if (!value) throw new Error("Missing fixture cookie " + name);
  return value;
}

function accountOf(name: string) {
  const value = ids.get(name);
  if (!value) throw new Error("Missing fixture account " + name);
  return value;
}

function join(communityId: string, name: string) {
  return app.join(communityId, accountOf(name), name);
}

function share(name: string, slots: UsualTimeSlot[], timeZone: string | null = null) {
  const values = { slots: JSON.stringify(slots), checkedAt: new Date(), timeZone };
  app.db.insert(accountUsualTimes).values({ accountId: accountOf(name), ...values })
    .onConflictDoUpdate({ target: accountUsualTimes.accountId, set: values }).run();
}

const read = async (name: string, communityId: string) => {
  const response = await app.request("/api/communities/" + communityId + "/suggested-times", { cookie: cookie(name) });
  expect(response.status).toBe(200);
  return suggestedTimesSchema.parse(await response.json());
};

beforeAll(async () => {
  app = await openFeatureTestApp((db, auth) => [UsualTimesModule.register(db, auth)]);
  for (const name of ["st-owner", "st-a", "st-b", "st-c", "st-d", "st-e", "st-f", "st-g", "st-out", "st-other"]) {
    const email = name + "@example.test";
    app.register(email);
    cookies.set(name, app.signIn(email));
    const row = app.db.select({ id: user.id }).from(user).where(eq(user.email, email)).get();
    if (!row) throw new Error("Missing fixture account");
    ids.set(name, row.id);
  }
});
afterAll(async () => app?.close());

it("requires a session and hides the community from non-members and unknown ids", async () => {
  const communityId = createCommunity("st-owner", "Guarded");
  expect((await app.request("/api/communities/" + communityId + "/suggested-times")).status).toBe(401);
  for (const [name, id] of [["st-out", communityId], ["st-owner", randomUUID()]] as const) {
    const response = await app.request("/api/communities/" + id + "/suggested-times", { cookie: cookie(name) });
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ code: "COMMUNITY_NOT_FOUND" });
  }
  const suspendedId = join(communityId, "st-other");
  app.db.update(membership).set({ status: "suspended" }).where(eq(membership.id, suspendedId)).run();
  expect((await app.request("/api/communities/" + communityId + "/suggested-times", { cookie: cookie("st-other") })).status).toBe(404);
  app.db.update(membership).set({ status: "revoked" }).where(eq(membership.id, suspendedId)).run();
  expect((await app.request("/api/communities/" + communityId + "/suggested-times", { cookie: cookie("st-other") })).status).toBe(404);
});

it("reports an empty community and counts members without a usable grid only in the total", async () => {
  const communityId = createCommunity("st-owner", "Quiet");
  expect(await read("st-owner", communityId)).toEqual({ membersTotal: 1, membersShared: 0, suggestions: [] });
  join(communityId, "st-g");
  share("st-g", []);
  expect(await read("st-owner", communityId)).toEqual({ membersTotal: 2, membersShared: 0, suggestions: [] });
});

it("counts suits per cell, ranks by count then day then part, and limits the list", async () => {
  const communityId = createCommunity("st-owner", "Ranked");
  for (const name of ["st-a", "st-b", "st-c", "st-d", "st-e", "st-f"]) join(communityId, name);
  share("st-a", [slot("thu", "evening"), slot("mon", "evening"), slot("mon", "morning")]);
  share("st-b", [slot("thu", "evening"), slot("mon", "evening"), slot("sat", "afternoon")]);
  share("st-c", [slot("thu", "evening"), slot("tue", "morning"), slot("sun", "evening")]);
  share("st-d", [slot("sun", "evening"), slot("fri", "morning")]);
  share("st-e", []);
  const result = await read("st-a", communityId);
  expect(result.membersTotal).toBe(7);
  expect(result.membersShared).toBe(4);
  expect(result.suggestions).toEqual([
    { day: "thu", part: "evening", suits: 3 },
    { day: "mon", part: "evening", suits: 2 },
    { day: "sun", part: "evening", suits: 2 },
    { day: "mon", part: "morning", suits: 1 },
    { day: "tue", part: "morning", suits: 1 },
  ]);
  expect(result.suggestions).toHaveLength(suggestedTimesLimit);
  // Ties fall back to day order, then part order.
  share("st-f", [slot("fri", "morning"), slot("fri", "afternoon"), slot("fri", "evening")]);
  expect((await read("st-owner", communityId)).suggestions).toEqual([
    { day: "thu", part: "evening", suits: 3 },
    { day: "mon", part: "evening", suits: 2 },
    { day: "fri", part: "morning", suits: 2 },
    { day: "sun", part: "evening", suits: 2 },
    { day: "mon", part: "morning", suits: 1 },
  ]);
});

it("counts only each community's own active members and never leaks across communities", async () => {
  const north = createCommunity("st-owner", "North");
  const south = createCommunity("st-other", "South");
  join(north, "st-a");
  join(north, "st-b");
  join(south, "st-b");
  join(south, "st-c");
  const lapsed = join(north, "st-d");
  share("st-a", [slot("mon", "morning")]);
  share("st-b", [slot("mon", "morning"), slot("wed", "evening")]);
  share("st-c", [slot("sat", "morning")]);
  share("st-d", [slot("mon", "morning")]);
  expect(await read("st-owner", north)).toEqual({
    membersTotal: 4, membersShared: 3, suggestions: [{ day: "mon", part: "morning", suits: 3 }, { day: "wed", part: "evening", suits: 1 }],
  });
  app.db.update(membership).set({ status: "suspended" }).where(eq(membership.id, lapsed)).run();
  expect(await read("st-owner", north)).toEqual({
    membersTotal: 3, membersShared: 2, suggestions: [{ day: "mon", part: "morning", suits: 2 }, { day: "wed", part: "evening", suits: 1 }],
  });
  expect(await read("st-other", south)).toEqual({
    membersTotal: 3, membersShared: 2, suggestions: [{ day: "mon", part: "morning", suits: 1 }, { day: "wed", part: "evening", suits: 1 }, { day: "sat", part: "morning", suits: 1 }],
  });
  const crossing = await app.request("/api/communities/" + south + "/suggested-times", { cookie: cookie("st-a") });
  expect(crossing.status).toBe(404);
  expect(Object.keys(await read("st-b", south)).sort()).toEqual(["membersShared", "membersTotal", "suggestions"]);
});

const windowPath = (id: string) => "/api/communities/" + id + "/suggested-times/window";
const morning = { startAt: "2027-01-09T19:00:00.000Z", durationMinutes: 60 };

it("accepts only a resolved instant and a bounded duration from an active member", async () => {
  const id = createCommunity("st-owner", "Protected windows");
  const path = windowPath(id);
  const post = { method: "POST", json: morning } as const;
  expect((await app.request(path, post)).status).toBe(401);
  expect((await app.request(path, { ...post, cookie: cookie("st-out") })).status).toBe(404);
  const member = join(id, "st-a");
  app.db.update(membership).set({ status: "suspended" }).where(eq(membership.id, member)).run();
  expect((await app.request(path, { ...post, cookie: cookie("st-a") })).status).toBe(404);
  const signed = { ...post, cookie: cookie("st-owner") };
  for (const change of [
    { memberIds: [member] }, { timeZone: "UTC" }, { startAt: "2027-01-09T19:00" }, { startAt: "2027-02-30T10:00:00Z" },
    { durationMinutes: 0 }, { durationMinutes: 1441 }, { durationMinutes: 2.5 }, { durationMinutes: "60" },
  ]) expect((await app.request(path, { ...signed, json: { ...morning, ...change } })).status).toBe(400);
  expect((await app.request(path + "?memberId=" + member, signed)).status).toBe(400);
  app.db.update(community).set({ featureSwitches: JSON.stringify({ meetups: "off" }) }).where(eq(community.id, id)).run();
  expect((await app.request(path, signed)).status).toBe(404);
});

it("returns only totals, counting the whole window in each active sharer's usable saved zone", async () => {
  const id = createCommunity("st-owner", "Windows");
  async function fit(json = morning) {
    const response = await app.request(windowPath(id), { method: "POST", cookie: cookie("st-owner"), json });
    expect(response.status).toBe(200);
    return windowFitSchema.parse(await response.json());
  }
  expect(await fit()).toEqual({ membersTotal: 1, membersShared: 0, membersKnown: 0, suits: 0 });
  for (const name of ["st-a", "st-b", "st-c", "st-d", "st-e"]) join(id, name);
  const lapsed = join(id, "st-f");
  app.db.update(membership).set({ status: "suspended" }).where(eq(membership.id, lapsed)).run();
  const saturday = [slot("sat", "morning")];
  share("st-a", saturday, "America/Los_Angeles");
  share("st-b", [slot("sat", "afternoon")], "America/New_York");
  share("st-c", saturday);
  share("st-d", saturday, "Not/AZone");
  share("st-e", [], "UTC");
  share("st-f", saturday, "America/Los_Angeles");
  share("st-out", saturday, "America/Los_Angeles");
  expect((await read("st-owner", id)).suggestions[0]).toEqual({ day: "sat", part: "morning", suits: 3 });
  const counts = { membersTotal: 6, membersShared: 4, membersKnown: 2 };
  expect(await fit()).toEqual({ ...counts, suits: 2 });
  expect(await fit({ ...morning, durationMinutes: 61 })).toEqual({ ...counts, suits: 1 });
  expect(await fit({ ...morning, startAt: "2027-01-09T19:30:00Z" })).toEqual({ ...counts, suits: 1 });
  expect(await fit({ ...morning, durationMinutes: 1440 })).toEqual({ ...counts, suits: 0 });
});
