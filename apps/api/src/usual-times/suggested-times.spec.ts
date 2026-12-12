import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { suggestedTimesLimit, suggestedTimesSchema } from "../../../../libs/contracts/src/usual-times.js";
import type { UsualTimeSlot } from "../../../../libs/contracts/src/usual-times.js";
import { accountUsualTimes, membership, user } from "../db/schema.js";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";

let app: TestApp;
const cookies = new Map<string, string>();
const ids = new Map<string, string>();

const slot = (day: UsualTimeSlot["day"], part: UsualTimeSlot["part"]): UsualTimeSlot => ({ day, part });

async function createCommunity(ownerName: string, name: string) {
  const response = await app.request("/api/communities", {
    cookie: cookie(ownerName), headers: { "idempotency-key": randomUUID() },
    json: { name, purpose: "Make plans", guidelines: "Be kind", displayName: ownerName, theme: "grove" },
  });
  expect(response.status).toBe(201);
  return communitySchema.parse(await response.json()).id;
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
  const id = randomUUID();
  app.db.insert(membership).values({ id, communityId, accountId: accountOf(name), displayName: name, role: "member", createdAt: new Date() }).run();
  return id;
}

function share(name: string, slots: UsualTimeSlot[]) {
  const values = { slots: JSON.stringify(slots), checkedAt: new Date() };
  app.db.insert(accountUsualTimes).values({ accountId: accountOf(name), ...values })
    .onConflictDoUpdate({ target: accountUsualTimes.accountId, set: values }).run();
}

const read = async (name: string, communityId: string) => {
  const response = await app.request("/api/communities/" + communityId + "/suggested-times", { cookie: cookie(name) });
  expect(response.status).toBe(200);
  return suggestedTimesSchema.parse(await response.json());
};

beforeAll(async () => {
  app = await openTestApp();
  for (const name of ["st-owner", "st-a", "st-b", "st-c", "st-d", "st-e", "st-f", "st-g", "st-out", "st-other"]) {
    const email = name + "@example.test";
    await app.register(email);
    cookies.set(name, await app.signIn(email));
    const row = app.db.select({ id: user.id }).from(user).where(eq(user.email, email)).get();
    if (!row) throw new Error("Missing fixture account");
    ids.set(name, row.id);
  }
});
afterAll(async () => app?.close());

it("requires a session and hides the community from non-members and unknown ids", async () => {
  const communityId = await createCommunity("st-owner", "Guarded");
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
  const communityId = await createCommunity("st-owner", "Quiet");
  expect(await read("st-owner", communityId)).toEqual({ membersTotal: 1, membersShared: 0, suggestions: [] });
  join(communityId, "st-g");
  share("st-g", []);
  expect(await read("st-owner", communityId)).toEqual({ membersTotal: 2, membersShared: 0, suggestions: [] });
});

it("counts suits per cell, ranks by count then day then part, and limits the list", async () => {
  const communityId = await createCommunity("st-owner", "Ranked");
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
  const north = await createCommunity("st-owner", "North");
  const south = await createCommunity("st-other", "South");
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
