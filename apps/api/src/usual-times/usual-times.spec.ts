import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { meetupWriteResultSchema } from "../../../../libs/contracts/src/meetup.js";
import { selfUsualTimesSchema } from "../../../../libs/contracts/src/usual-times.js";
import { membership, user } from "../db/schema.js";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";

let app: TestApp;
let owner: string;
let alice: string;
let bob: string;
let outsider: string;
let communityId: string;
let otherId: string;
let aliceMembershipId: string;
let bobMembershipId: string;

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
  const emails = ["ut-owner", "ut-alice", "ut-bob", "ut-outsider"].map((name) => name + "@example.test");
  for (const email of emails) await app.register(email);
  [owner, alice, bob, outsider] = [await app.signIn(emails[0] ?? ""), await app.signIn(emails[1] ?? ""), await app.signIn(emails[2] ?? ""), await app.signIn(emails[3] ?? "")];
  communityId = await createCommunity("Usual times community");
  otherId = await createCommunity("Other usual times community");
  aliceMembershipId = randomUUID();
  bobMembershipId = randomUUID();
  app.db.insert(membership).values([
    { id: aliceMembershipId, communityId, accountId: accountId(emails[1] ?? ""), displayName: "Alice", role: "member", createdAt: new Date() },
    { id: randomUUID(), communityId: otherId, accountId: accountId(emails[1] ?? ""), displayName: "Alice elsewhere", role: "member", createdAt: new Date() },
    { id: bobMembershipId, communityId, accountId: accountId(emails[2] ?? ""), displayName: "Bob", role: "member", createdAt: new Date() },
  ]).run();
});
afterAll(async () => app?.close());

const path = (id = communityId) => "/api/communities/" + id + "/usual-times/me";
const get = async (cookie: string, id = communityId) => {
  const response = await app.request(path(id), { cookie });
  expect(response.status).toBe(200);
  return selfUsualTimesSchema.parse(await response.json());
};
const put = (json: object, cookie: string, id = communityId) => app.request(path(id), { method: "PUT", json, cookie });
const dismiss = (cookie: string, id = communityId) => app.request(path(id) + "/prompt/dismiss", { method: "PUT", cookie });
const mon = { day: "mon", part: "morning" } as const;
const sunEvening = { day: "sun", part: "evening" } as const;
const wedAfternoon = { day: "wed", part: "afternoon" } as const;

/** The owner proposes the meetup (proposing adds the proposer's own RSVP); `cookie` answers it. */
async function rsvp(cookie: string, id = communityId, answers: ("yes" | "no" | null)[] = ["yes"]) {
  const base = "/api/communities/" + id + "/meetups";
  const created = await app.request(base, {
    method: "POST", cookie: owner, headers: { "idempotency-key": randomUUID() }, json: {
      title: "Coffee", description: "", localStart: "2040-01-15T15:00", planningZone: "America/New_York",
      utcOffsetMinutes: -300, durationMinutes: 60, mode: "in-person", location: "Room",
    },
  });
  expect(created.status).toBe(201);
  const { id: meetupId } = meetupWriteResultSchema.parse(await created.json());
  for (const [version, answer] of answers.entries()) {
    const response = await app.request(base + "/" + meetupId + "/rsvp", {
      method: "PUT", cookie, headers: { "idempotency-key": randomUUID() },
      json: { proposalRevision: 1, expectedRsvpVersion: version, answer, participationMode: null, shareAttendance: false },
    });
    expect(response.status).toBe(200);
  }
}

it("rejects signed-out requests and treats non-members as missing", async () => {
  expect((await app.request(path())).status).toBe(401);
  expect((await app.request(path(), { method: "PUT", json: { slots: [] } })).status).toBe(401);
  for (const cookie of [outsider]) {
    expect((await app.request(path(), { cookie })).status).toBe(404);
    expect((await put({ slots: [] }, cookie)).status).toBe(404);
    expect((await dismiss(cookie)).status).toBe(404);
  }
});

it("treats suspended members as missing", async () => {
  try {
    app.db.update(membership).set({ status: "suspended" }).where(eq(membership.id, bobMembershipId)).run();
    expect((await app.request(path(), { cookie: bob })).status).toBe(404);
    expect((await put({ slots: [] }, bob)).status).toBe(404);
    expect((await dismiss(bob)).status).toBe(404);
  } finally {
    app.db.update(membership).set({ status: "active" }).where(eq(membership.id, bobMembershipId)).run();
  }
});

it("saves the whole grid in canonical order and rejects invalid input", async () => {
  expect(await get(alice)).toEqual({ slots: [], promptDue: false });
  const saved = await put({ slots: [sunEvening, wedAfternoon, mon] }, alice);
  expect(saved.status).toBe(200);
  const canonical = [mon, wedAfternoon, sunEvening];
  expect(await saved.json()).toEqual({ slots: canonical, promptDue: false });
  expect(await get(alice)).toEqual({ slots: canonical, promptDue: false });
  expect((await put({ slots: [mon] }, alice)).status).toBe(200);
  expect((await get(alice)).slots).toEqual([mon]);

  const everySlot = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"].flatMap((day) => ["morning", "afternoon", "evening"].map((part) => ({ day, part })));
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
  expect(await get(alice)).toEqual({ slots: [], promptDue: false });
});

it("keeps times separate per community and per member", async () => {
  expect((await put({ slots: [mon] }, alice)).status).toBe(200);
  expect(await get(alice, otherId)).toEqual({ slots: [], promptDue: false });
  expect((await put({ slots: [sunEvening] }, alice, otherId)).status).toBe(200);
  expect((await get(alice)).slots).toEqual([mon]);
  expect((await get(alice, otherId)).slots).toEqual([sunEvening]);

  expect(await get(bob)).toEqual({ slots: [], promptDue: false });
  expect(await get(owner)).toEqual({ slots: [], promptDue: false });
  expect((await put({ slots: [wedAfternoon] }, bob)).status).toBe(200);
  expect((await get(alice)).slots).toEqual([mon]);
  expect((await get(owner)).slots).toEqual([]);
});

it("asks only after a first answered RSVP and never again once answered", async () => {
  const fresh = randomUUID();
  const freshCookieEmail = "ut-fresh@example.test";
  await app.register(freshCookieEmail);
  const fresher = await app.signIn(freshCookieEmail);
  app.db.insert(membership).values([
    { id: fresh, communityId, accountId: accountId(freshCookieEmail), displayName: "Fresh", role: "member", createdAt: new Date() },
    { id: randomUUID(), communityId: otherId, accountId: accountId(freshCookieEmail), displayName: "Fresh elsewhere", role: "member", createdAt: new Date() },
  ]).run();
  expect((await get(fresher)).promptDue).toBe(false);
  await rsvp(fresher, otherId);
  expect((await get(fresher)).promptDue).toBe(false);
  await rsvp(fresher, communityId, ["no"]);
  expect((await get(fresher)).promptDue).toBe(true);
  expect((await get(fresher, otherId)).promptDue).toBe(true);

  expect((await put({ slots: [mon] }, fresher)).status).toBe(200);
  expect((await get(fresher)).promptDue).toBe(false);
  expect((await dismiss(fresher)).status).toBe(204);
  expect(await get(fresher)).toEqual({ slots: [mon], promptDue: false });

  expect((await dismiss(fresher, otherId)).status).toBe(204);
  expect(await get(fresher, otherId)).toEqual({ slots: [], promptDue: false });
});

it("does not ask when the only RSVP was cleared", async () => {
  const email = "ut-clearer@example.test";
  await app.register(email);
  const cookie = await app.signIn(email);
  app.db.insert(membership).values({ id: randomUUID(), communityId, accountId: accountId(email), displayName: "Clearer", role: "member", createdAt: new Date() }).run();
  await rsvp(cookie, communityId, ["yes", null]);
  expect((await get(cookie)).promptDue).toBe(false);
});

it("does not expose usual times through profile or directory responses", async () => {
  expect((await put({ slots: [mon, sunEvening] }, alice)).status).toBe(200);
  const profile = await app.request("/api/communities/" + communityId + "/members/" + aliceMembershipId + "/profile", { cookie: owner });
  expect(profile.status).toBe(200);
  const directory = await app.request("/api/communities/" + communityId + "/members", { cookie: owner });
  expect(directory.status).toBe(200);
  for (const response of [profile, directory]) {
    const text = JSON.stringify(await response.json());
    expect(text).not.toMatch(/usual|slots|morning|evening/i);
  }
});
