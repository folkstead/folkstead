import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { selfUsualTimesSchema } from "../../../../libs/contracts/src/usual-times.js";
import { accountUsualTimes, membership, user } from "../db/schema.js";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";
import { usualTimesReminderIntervalMs } from "./usual-times.service.js";

let app: TestApp;
let owner: string;
let alice: string;
let bob: string;
let loner: string;
let aliceId: string;
let communityId: string;
let aliceMembershipId: string;

async function createCommunity(name: string) {
  const response = await app.request("/api/communities", {
    cookie: owner, headers: { "idempotency-key": randomUUID() },
    json: { name, purpose: "Make plans", guidelines: "Be kind", displayName: "Organizer", theme: "grove" },
  });
  expect(response.status).toBe(201);
  return communitySchema.parse(await response.json()).id;
}

function accountId(email: string) {
  const account = app.db.select({ id: user.id }).from(user).where(eq(user.email, email)).get();
  if (!account) throw new Error("Missing fixture account");
  return account.id;
}

beforeAll(async () => {
  app = await openTestApp();
  const emails = ["ut-owner", "ut-alice", "ut-bob", "ut-loner"].map((name) => name + "@example.test");
  for (const email of emails) await app.register(email);
  const [ownerEmail = "", aliceEmail = "", bobEmail = "", lonerEmail = ""] = emails;
  owner = await app.signIn(ownerEmail);
  alice = await app.signIn(aliceEmail);
  bob = await app.signIn(bobEmail);
  loner = await app.signIn(lonerEmail);
  aliceId = accountId(aliceEmail);
  communityId = await createCommunity("Usual times community");
  aliceMembershipId = randomUUID();
  app.db.insert(membership).values({ id: aliceMembershipId, communityId, accountId: aliceId, displayName: "Alice", role: "member", createdAt: new Date() }).run();
});
afterAll(async () => app?.close());

const path = "/api/account/usual-times";
const get = async (cookie: string) => {
  const response = await app.request(path, { cookie });
  expect(response.status).toBe(200);
  return selfUsualTimesSchema.parse(await response.json());
};
const put = (json: object, cookie: string) => app.request(path, { method: "PUT", json, cookie });
const confirm = (cookie: string) => app.request(path + "/confirm", { method: "PUT", cookie });
const dismiss = (cookie: string) => app.request(path + "/dismiss", { method: "PUT", cookie });
const mon = { day: "mon", part: "morning" } as const;
const sunEvening = { day: "sun", part: "evening" } as const;
const wedAfternoon = { day: "wed", part: "afternoon" } as const;
const age = (id: string, ms: number) => app.db.update(accountUsualTimes).set({ checkedAt: new Date(Date.now() - ms) }).where(eq(accountUsualTimes.accountId, id)).run();
const day = 24 * 60 * 60 * 1000;

it("rejects signed-out requests on every route", async () => {
  expect((await app.request(path)).status).toBe(401);
  expect((await app.request(path, { method: "PUT", json: { slots: [] } })).status).toBe(401);
  expect((await app.request(path + "/confirm", { method: "PUT" })).status).toBe(401);
  expect((await app.request(path + "/dismiss", { method: "PUT" })).status).toBe(401);
});

it("saves the whole grid in canonical order and rejects invalid input", async () => {
  expect(await get(alice)).toEqual({ slots: [], reminder: "setup" });
  const saved = await put({ slots: [sunEvening, wedAfternoon, mon] }, alice);
  expect(saved.status).toBe(200);
  const canonical = [mon, wedAfternoon, sunEvening];
  expect(await saved.json()).toEqual({ slots: canonical, reminder: null });
  expect(await get(alice)).toEqual({ slots: canonical, reminder: null });
  expect((await put({ slots: [mon] }, alice)).status).toBe(200);
  expect((await get(alice)).slots).toEqual([mon]);

  const everySlot = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"].flatMap((d) => ["morning", "afternoon", "evening"].map((part) => ({ day: d, part })));
  expect((await put({ slots: everySlot }, alice)).status).toBe(200);
  const invalid: object[] = [
    { slots: [{ day: "funday", part: "morning" }] }, { slots: [{ day: "mon", part: "night" }] },
    { slots: [mon, mon] }, { slots: [{ ...mon, extra: true }] }, { slots: [], extra: 1 },
    { slots: [...everySlot, mon] }, {}, { slots: "mon" },
  ];
  for (const json of invalid) {
    const response = await put(json, alice);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "INVALID_INPUT" });
  }
  expect((await get(alice)).slots).toHaveLength(21);
  expect((await put({ slots: [] }, alice)).status).toBe(200);
  expect(await get(alice)).toEqual({ slots: [], reminder: null });
});

it("keeps each account's times separate, even inside a shared community", async () => {
  expect((await put({ slots: [mon] }, alice)).status).toBe(200);
  expect(await get(bob)).toEqual({ slots: [], reminder: "setup" });
  expect((await put({ slots: [wedAfternoon] }, bob)).status).toBe(200);
  expect((await get(alice)).slots).toEqual([mon]);
  expect((await get(bob)).slots).toEqual([wedAfternoon]);
  // The owner of a community Alice belongs to sees nothing of hers.
  expect((await get(owner)).slots).toEqual([]);
});

it("is the same for every community and for an account with no membership", async () => {
  expect((await put({ slots: [sunEvening] }, loner)).status).toBe(200);
  expect((await get(loner)).slots).toEqual([sunEvening]);
  const secondId = await createCommunity("Second usual times community");
  app.db.insert(membership).values({ id: randomUUID(), communityId: secondId, accountId: accountId("ut-loner@example.test"), displayName: "Loner", role: "member", createdAt: new Date() }).run();
  expect((await get(loner)).slots).toEqual([sunEvening]);
  app.db.delete(membership).where(eq(membership.communityId, secondId)).run();
  expect((await get(loner)).slots).toEqual([sunEvening]);
});

it("reminds to set up, then to confirm once the last check is over seven days old", async () => {
  const email = "ut-remind@example.test";
  await app.register(email);
  const cookie = await app.signIn(email);
  const id = accountId(email);
  expect(await get(cookie)).toEqual({ slots: [], reminder: "setup" });
  expect((await confirm(cookie)).status).toBe(204);
  expect((await get(cookie)).reminder).toBe("setup");

  expect((await put({ slots: [mon] }, cookie)).status).toBe(200);
  expect((await get(cookie)).reminder).toBeNull();
  age(id, usualTimesReminderIntervalMs - 60_000);
  expect((await get(cookie)).reminder).toBeNull();
  age(id, usualTimesReminderIntervalMs + 60_000);
  expect(await get(cookie)).toEqual({ slots: [mon], reminder: "confirm" });
  expect((await confirm(cookie)).status).toBe(204);
  expect(await get(cookie)).toEqual({ slots: [mon], reminder: null });
  age(id, 8 * day);
  expect((await dismiss(cookie)).status).toBe(204);
  expect(await get(cookie)).toEqual({ slots: [mon], reminder: "confirm" });
});

it("dismisses once without overwriting, and an empty grid is not reminded", async () => {
  const email = "ut-dismiss@example.test";
  await app.register(email);
  const cookie = await app.signIn(email);
  expect((await dismiss(cookie)).status).toBe(204);
  expect(await get(cookie)).toEqual({ slots: [], reminder: null });
  age(accountId(email), 30 * day);
  expect((await get(cookie)).reminder).toBeNull();
  expect((await put({ slots: [mon] }, cookie)).status).toBe(200);
  expect((await dismiss(cookie)).status).toBe(204);
  expect(await get(cookie)).toEqual({ slots: [mon], reminder: null });
});

it("does not expose usual times through profile or directory responses", async () => {
  expect((await put({ slots: [mon, sunEvening] }, alice)).status).toBe(200);
  const profile = await app.request("/api/communities/" + communityId + "/members/" + aliceMembershipId + "/profile", { cookie: owner });
  expect(profile.status).toBe(200);
  const directory = await app.request("/api/communities/" + communityId + "/members", { cookie: owner });
  expect(directory.status).toBe(200);
  for (const response of [profile, directory]) {
    expect(JSON.stringify(await response.json())).not.toMatch(/usual|slots|morning|evening|reminder/i);
  }
});
