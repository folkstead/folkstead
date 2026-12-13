import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { meetupDetailSchema, meetupPageSchema, meetupPrioritiesSchema, meetupWriteResultSchema } from "../../../../libs/contracts/src/meetup.js";
import { meetup, meetupChangeNotice } from "../db/schema.js";
import { openTestApp } from "../testing/test-app.js";
import { membership, user } from "#platform/api/schema";
import type { TestApp } from "../testing/test-app.js";

const people = ["organizer", "yes", "maybe", "no", "silent", "late"] as const;
type Person = (typeof people)[number];

let app: TestApp;
const cookieMap = new Map<Person, string>();
const accountMap = new Map<Person, string>();
const membershipMap = new Map<Person, string>();
function need(map: Map<Person, string>, person: Person) {
  const value = map.get(person);
  if (value === undefined) throw new Error("Missing fixture for " + person);
  return value;
}
const cookie = (person: Person) => need(cookieMap, person);
const account = (person: Person) => need(accountMap, person);
const memberId = (person: Person) => need(membershipMap, person);
let homeId: string;
let otherId: string;
let foreignId: string;
let otherMembershipId: string;

const path = (id = homeId) => "/api/communities/" + id + "/meetups";
const hybrid = {
  title: "Garden walk", description: "Bring boots",
  localStart: "2040-01-15T15:00", planningZone: "America/New_York", utcOffsetMinutes: -300,
  durationMinutes: 60, mode: "hybrid", location: "Old gate room", meetingUrl: "https://meet.example.test/old",
};

async function createCommunity(name: string) {
  const response = await app.request("/api/communities", {
    cookie: cookie("organizer"), headers: { "idempotency-key": randomUUID() },
    json: { name, purpose: "Make plans", guidelines: "Be kind", displayName: "Organizer", theme: "grove" },
  });
  expect(response.status).toBe(201);
  return communitySchema.parse(await response.json()).id;
}

beforeAll(async () => {
  app = await openTestApp();
  for (const person of people) {
    const email = `home-notice-${person}@example.test`;
    await app.register(email);
    cookieMap.set(person, await app.signIn(email));
    const row = app.db.select({ id: user.id }).from(user).where(eq(user.email, email)).get();
    if (!row) throw new Error("Missing fixture account");
    accountMap.set(person, row.id);
  }
  homeId = await createCommunity("Home notices");
  otherId = await createCommunity("Other notices");
  foreignId = await createCommunity("Foreign notices");
  for (const person of people) {
    if (person === "organizer") continue;
    membershipMap.set(person, randomUUID());
    app.db.insert(membership).values({
      id: memberId(person), communityId: homeId, accountId: account(person),
      displayName: person, role: "member", createdAt: new Date(),
    }).run();
  }
  otherMembershipId = randomUUID();
  app.db.insert(membership).values({
    id: otherMembershipId, communityId: otherId, accountId: account("yes"),
    displayName: "yes elsewhere", role: "member", createdAt: new Date(),
  }).run();
});
afterAll(async () => app?.close());

function send(method: string, url: string, json: object, person: Person = "organizer") {
  return app.request(url, { method, json, cookie: cookie(person), headers: { "idempotency-key": randomUUID() } });
}

async function propose(json: object = hybrid, scopedPath = path()) {
  const response = await send("POST", scopedPath, json);
  expect(response.status).toBe(201);
  return scopedPath + "/" + meetupWriteResultSchema.parse(await response.json()).id;
}

async function details(url: string, person: Person = "organizer") {
  const response = await app.request(url, { cookie: cookie(person) });
  expect(response.status).toBe(200);
  return meetupDetailSchema.parse(await response.json());
}

async function answer(url: string, person: Person, value: "yes" | "maybe" | "no") {
  const current = await details(url, person);
  const response = await send("PUT", url + "/rsvp", {
    proposalRevision: current.proposalRevision, expectedRsvpVersion: current.ownRsvp.version, answer: value,
    participationMode: value === "no" ? null : "online", shareAttendance: false, declineReason: null,
  }, person);
  expect(response.status).toBe(200);
}

async function reschedule(url: string, changes: object) {
  const current = await details(url);
  const response = await send("PATCH", url, { ...hybrid, ...changes, expectedVersion: current.version });
  expect(response.status).toBe(200);
}

/** Reads Home's summary and Upcoming for one member and asserts both surfaces agree. */
async function surfaces(person: Person, id = homeId) {
  const [home, upcoming] = await Promise.all([
    app.request(path(id) + "/priorities", { cookie: cookie(person) }), app.request(path(id), { cookie: cookie(person) }),
  ]);
  expect(home.status).toBe(200);
  expect(upcoming.status).toBe(200);
  expect(home.headers.get("cache-control")).toMatch(/\bno-store\b/);
  const notices = meetupPrioritiesSchema.parse(await home.json()).changeNotices;
  expect(notices).toEqual(meetupPageSchema.parse(await upcoming.json()).changeNotices);
  return notices;
}

async function everyone(expected: Partial<Record<Person, number>>) {
  for (const person of people) expect((await surfaces(person)).length, person).toBe(expected[person] ?? 0);
}

const dismiss = (url: string, version: number, person: Person) =>
  app.request(url + "/change-notice/dismiss", { method: "PUT", json: { version }, cookie: cookie(person) });

it("delivers the same change notices on Home and Upcoming, only to members who replied Yes or Maybe", async () => {
  const url = await propose();
  const { id } = await details(url);
  await answer(url, "yes", "yes");
  await answer(url, "maybe", "maybe");
  await answer(url, "no", "no");
  await everyone({});

  await reschedule(url, { localStart: "2040-01-16T15:00", durationMinutes: 90, location: "New gate room", meetingUrl: "https://meet.example.test/new" });
  await everyone({ yes: 1, maybe: 1 });
  const [first] = await surfaces("yes");
  expect(first).toMatchObject({
    meetupId: id, version: 2, needsReply: true, change: { kind: "updated", previousDurationMinutes: 60 },
    currentDurationMinutes: 90,
  });
  expect(first?.change).toMatchObject({ previousTime: { startAt: "2040-01-15T20:00:00.000Z" } });
  expect(first?.currentTime).toEqual({ startAt: "2040-01-16T20:00:00.000Z", planningZone: "America/New_York" });
  const raw = await (await app.request(path() + "/priorities", { cookie: cookie("yes") })).text();
  for (const secret of ["Old gate room", "New gate room", "meet.example.test"]) expect(raw).not.toContain(secret);

  await answer(url, "late", "yes");
  await everyone({ yes: 1, maybe: 1 });
  await answer(url, "yes", "yes");
  expect((await surfaces("yes"))[0]?.needsReply).toBe(false);
  expect((await surfaces("maybe"))[0]?.needsReply).toBe(true);

  await reschedule(url, { localStart: "2040-01-17T15:00", durationMinutes: 90 });
  await everyone({ yes: 1, maybe: 1, late: 1 });
  expect((await surfaces("yes"))[0]?.version).toBe(3);

  await reschedule(url, { localStart: "2040-01-17T15:00", durationMinutes: 90, title: "Garden walk, renamed" });
  expect((await surfaces("yes"))[0]).toMatchObject({ version: 3, title: "Garden walk, renamed" });

  expect((await dismiss(url, 2, "yes")).status).toBe(204);
  await everyone({ yes: 1, maybe: 1, late: 1 });
  expect((await dismiss(url, 3, "yes")).status).toBe(204);
  await everyone({ maybe: 1, late: 1 });

  const cancel = await send("POST", url + "/cancel", { expectedVersion: (await details(url)).version });
  expect(cancel.status).toBe(200);
  await everyone({ maybe: 1, late: 1 });
  expect((await surfaces("maybe"))[0]).toMatchObject({ change: { kind: "cancelled" }, needsReply: false, currentTime: null });

  const second = await propose({ ...hybrid, title: "Second walk" });
  await answer(second, "yes", "yes");
  await reschedule(second, { title: "Second walk", localStart: "2040-02-01T15:00" });
  expect((await dismiss(second, 2, "yes")).status).toBe(204);
  await answer(second, "yes", "yes");
  expect(((await send("POST", second + "/cancel", { expectedVersion: (await details(second)).version })).status)).toBe(200);
  expect((await surfaces("yes")).map((notice) => notice.title)).toEqual(["Second walk"]);

  const expiring = and(eq(meetupChangeNotice.meetupId, id), eq(meetupChangeNotice.memberId, memberId("maybe")));
  const month = 30 * 24 * 60 * 60 * 1000;
  app.db.update(meetupChangeNotice).set({ changedAt: new Date(Date.now() - month + 60_000) }).where(expiring).run();
  await everyone({ yes: 1, maybe: 1, late: 1 });
  app.db.update(meetupChangeNotice).set({ changedAt: new Date(Date.now() - month) }).where(expiring).run();
  await everyone({ yes: 1, late: 1 });
});

it("keeps a cancellation on Home after the meetup leaves Upcoming", async () => {
  const url = await propose({ ...hybrid, title: "Picnic" });
  const { id } = await details(url);
  await answer(url, "silent", "yes");
  expect((await send("POST", url + "/confirm", { expectedVersion: 1 })).status).toBe(200);
  const read = async () => meetupPrioritiesSchema.parse(await (await app.request(path() + "/priorities", { cookie: cookie("silent") })).json());
  expect((await read()).nextConfirmed?.id).toBe(id);
  expect((await send("POST", url + "/cancel", { expectedVersion: 2 })).status).toBe(200);
  expect((await read()).nextConfirmed).toBeNull();
  expect((await surfaces("silent"))[0]).toMatchObject({ meetupId: id, change: { kind: "cancelled" } });

  app.db.update(meetup).set({ startAt: new Date(Date.now() - 86_400_000) }).where(eq(meetup.id, id)).run();
  const upcoming = meetupPageSchema.parse(await (await app.request(path(), { cookie: cookie("silent") })).json());
  expect(upcoming.items.map((item) => item.id)).not.toContain(id);
  expect((await surfaces("silent"))[0]).toMatchObject({ meetupId: id, change: { kind: "cancelled" } });
  const past = meetupPageSchema.parse(await (await app.request(path() + "?view=past", { cookie: cookie("silent") })).json());
  expect(past.items.find((item) => item.id === id)?.status).toBe("cancelled");
  expect(past.changeNotices).toEqual([]);
  expect((await details(url, "silent")).status).toBe("cancelled");
});

it("scopes Home change notices to the community and the caller's active membership", async () => {
  const homeUrl = await propose({ ...hybrid, title: "Home only" });
  await answer(homeUrl, "yes", "yes");
  await reschedule(homeUrl, { title: "Home only", localStart: "2040-03-01T15:00" });
  const before = (await surfaces("yes")).map((notice) => notice.title);
  expect(before).toContain("Home only");
  expect(await surfaces("yes", otherId)).toEqual([]);

  const otherUrl = await propose({ ...hybrid, title: "Other only" }, path(otherId));
  await answer(otherUrl, "yes", "yes");
  await reschedule(otherUrl, { title: "Other only", localStart: "2040-03-02T15:00" });
  expect((await surfaces("yes", otherId)).map((notice) => notice.title)).toEqual(["Other only"]);
  expect((await surfaces("yes")).map((notice) => notice.title)).not.toContain("Other only");

  const homeMeetupId = homeUrl.split("/").at(-1);
  const crossed = await app.request(path(otherId) + "/" + homeMeetupId + "/change-notice/dismiss", {
    method: "PUT", json: { version: 2 }, cookie: cookie("yes"),
  });
  expect(crossed.status).toBe(204);
  expect((await surfaces("yes")).map((notice) => notice.title)).toContain("Home only");

  for (const target of [foreignId, randomUUID()]) {
    const response = await app.request(path(target) + "/priorities", { cookie: cookie("yes") });
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ code: "COMMUNITY_NOT_FOUND" });
  }
  expect((await app.request(path() + "/priorities")).status).toBe(401);

  const own = eq(membership.id, memberId("yes"));
  app.db.update(membership).set({ status: "suspended" }).where(own).run();
  expect((await app.request(path() + "/priorities", { cookie: cookie("yes") })).status).toBe(404);
  expect((await dismiss(homeUrl, 2, "yes")).status).toBe(404);
  expect((await app.request(path(otherId) + "/priorities", { cookie: cookie("yes") })).status).toBe(200);
  app.db.update(membership).set({ status: "active" }).where(own).run();
  expect((await surfaces("yes")).map((notice) => notice.title)).toContain("Home only");
  app.db.update(membership).set({ status: "revoked" }).where(own).run();
  expect((await app.request(path() + "/priorities", { cookie: cookie("yes") })).status).toBe(404);
  app.db.update(membership).set({ status: "active" }).where(own).run();

  app.db.update(user).set({ status: "suspended" }).where(eq(user.id, account("yes"))).run();
  for (const id of [homeId, otherId]) expect((await app.request(path(id) + "/priorities", { cookie: cookie("yes") })).status).toBe(401);
});
