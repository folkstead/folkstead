import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { meetupDetailSchema, meetupWriteResultSchema } from "#contracts/meetup";
import { memberExtensions } from "#platform/api";
import { openFeatureTestApp } from "#platform/api-testing";
import type { FeatureTestApp } from "#platform/api-testing";
import { membership } from "#platform/api/schema";
import { MeetupsModule } from "./meetups.module.js";
import { quietMeetupChat } from "./quiet-meetup-chat.js";
import { meetupRsvp } from "./schema.js";

const people = ["owner", "host", "alice", "bob", "carol", "dave", "outsider"] as const;
type Person = typeof people[number];

let app: FeatureTestApp;
let communityId: string;
let otherId: string;
const cookies = new Map<Person, string>();
const members = new Map<Person, string>();
const otherMembers = new Map<Person, string>();
const accounts = new Map<Person, string>();

const cookie = (person: Person) => cookies.get(person) ?? "";
const path = (id = communityId) => "/api/communities/" + id + "/meetups";
const schedule = {
  title: "Garden walk", description: "", localStart: "2040-01-15T15:00", planningZone: "America/New_York",
  utcOffsetMinutes: -300, durationMinutes: 60, mode: "in-person", location: "Old gate",
};
const online = { ...schedule, mode: "online", location: "", meetingUrl: "https://meet.example.test/room" };
const hybrid = { ...schedule, mode: "hybrid", meetingUrl: "https://meet.example.test/room" };
const no = { proposalRevision: 1, expectedRsvpVersion: 0, answer: "no", participationMode: null, declineReason: null };

function accountOf(person: Person) {
  const account = accounts.get(person);
  if (!account) throw new Error("Missing fixture account");
  return account;
}

beforeAll(async () => {
  app = await openFeatureTestApp((db, auth) => [MeetupsModule.register(db, auth, quietMeetupChat(), memberExtensions())]);
  for (const person of people) {
    const email = `decline-${person}@example.test`;
    accounts.set(person, app.register(email));
    cookies.set(person, app.signIn(email));
  }
  communityId = app.createCommunity(accountOf("owner"), "Decline community");
  otherId = app.createCommunity(accountOf("owner"), "Other decline community");
  for (const person of ["host", "alice", "bob", "carol", "dave"] as const) {
    for (const [id, ids] of [[communityId, members], [otherId, otherMembers]] as const) {
      const memberId = randomUUID();
      ids.set(person, memberId);
      app.db.insert(membership).values({
        id: memberId, communityId: id, accountId: accountOf(person), displayName: person + (id === communityId ? "" : " elsewhere"),
        role: "member", createdAt: new Date(),
      }).run();
    }
  }
});
afterAll(async () => app?.close());

function send(method: string, url: string, json: object, person: Person, key: string = randomUUID()) {
  return app.request(url, { method, json, cookie: cookie(person), headers: { "idempotency-key": key } });
}

async function propose(json: object = schedule, scopedPath = path()) {
  const response = await send("POST", scopedPath, json, "host");
  expect(response.status).toBe(201);
  return scopedPath + "/" + meetupWriteResultSchema.parse(await response.json()).id;
}

async function details(url: string, person: Person) {
  const response = await app.request(url, { cookie: cookie(person) });
  expect(response.status).toBe(200);
  return meetupDetailSchema.parse(await response.json());
}

function reply(url: string, person: Person, json: object, key?: string) {
  return send("PUT", url + "/rsvp", { ...no, ...json }, person, key);
}

it("rejects the place reason for an online meetup and accepts it for in-person and hybrid ones", async () => {
  const onlineUrl = await propose(online);
  const rejected = await reply(onlineUrl, "alice", { declineReason: "place" });
  expect(rejected.status).toBe(400);
  expect(JSON.stringify(await rejected.json())).toContain("declineReason");
  expect((await details(onlineUrl, "alice")).ownRsvp).toMatchObject({ answer: null, declineReason: null, version: 0 });
  expect((await reply(onlineUrl, "alice", { declineReason: "time" })).status).toBe(200);
  for (const json of [schedule, hybrid]) {
    const url = await propose(json);
    expect((await reply(url, "alice", { declineReason: "place" })).status).toBe(200);
    expect((await details(url, "alice")).ownRsvp).toMatchObject({ answer: "no", declineReason: "place" });
  }
});

it("rejects a reason that does not go with No", async () => {
  const url = await propose();
  const attending = { answer: "yes", participationMode: "in-person", declineReason: "time" };
  expect((await reply(url, "alice", attending)).status).toBe(400);
  expect((await reply(url, "alice", { answer: null, declineReason: "time" })).status).toBe(400);
  expect((await reply(url, "alice", { declineReason: "weather" })).status).toBe(400);
  expect((await details(url, "alice")).ownRsvp).toMatchObject({ answer: null, declineReason: null, version: 0 });
});

it("gives totals to the organizer and owners only, never names or member ids", async () => {
  const url = await propose();
  await reply(url, "alice", { declineReason: "time" });
  await reply(url, "bob", { declineReason: "time" });
  await reply(url, "carol", { declineReason: "not-this-time" });
  await reply(url, "dave", { declineReason: null });
  const totals = { time: 2, place: 0, notThisTime: 1, none: 1 };
  expect((await details(url, "host")).declineReasons).toEqual(totals);
  expect((await details(url, "owner")).declineReasons).toEqual(totals);
  for (const person of ["alice", "bob", "carol", "dave"] as const) expect((await details(url, person)).declineReasons).toBeNull();
  for (const person of ["host", "owner"] as const) {
    const json = JSON.stringify((await details(url, person)).declineReasons);
    expect(json).toBe(JSON.stringify(totals));
    for (const id of members.values()) expect(json).not.toContain(id);
    for (const name of people) expect(json).not.toContain(name);
  }
  // Each member still sees their own reason, and only their own.
  expect((await details(url, "alice")).ownRsvp.declineReason).toBe("time");
  expect((await details(url, "carol")).ownRsvp.declineReason).toBe("not-this-time");
  expect((await details(url, "dave")).ownRsvp.declineReason).toBeNull();
  expect((await details(url, "host")).ownRsvp.declineReason).toBeNull();
});

it("counts only active members of this community and its current proposal revision", async () => {
  const url = await propose();
  await reply(url, "alice", { declineReason: "time" });
  await reply(url, "bob", { declineReason: "time" });
  expect((await details(url, "host")).declineReasons).toMatchObject({ time: 2 });
  app.db.update(membership).set({ status: "revoked" }).where(eq(membership.id, members.get("bob") ?? "")).run();
  expect((await details(url, "host")).declineReasons).toMatchObject({ time: 1 });
  app.db.update(membership).set({ status: "active" }).where(eq(membership.id, members.get("bob") ?? "")).run();
  expect((await details(url, "host")).declineReasons).toMatchObject({ time: 2 });

  // A reschedule starts a new proposal revision, so the old reasons stop counting.
  const edit = { ...schedule, localStart: "2040-01-15T16:00", expectedVersion: 1 };
  expect((await send("PATCH", url, edit, "host")).status).toBe(200);
  const next = await details(url, "host");
  expect(next.proposalRevision).toBe(2);
  expect(next.declineReasons).toEqual({ time: 0, place: 0, notThisTime: 0, none: 0 });
  expect((await details(url, "alice")).ownRsvp).toMatchObject({ answer: null, declineReason: null });
});

it("keeps the totals inside their community, including for accounts that belong to both", async () => {
  const url = await propose();
  const other = await propose(schedule, path(otherId));
  await reply(url, "alice", { declineReason: "time" });
  await reply(other, "alice", { declineReason: "place" });
  await reply(other, "bob", { declineReason: "place" });
  expect((await details(url, "host")).declineReasons).toEqual({ time: 1, place: 0, notThisTime: 0, none: 0 });
  expect((await details(other, "host")).declineReasons).toEqual({ time: 0, place: 2, notThisTime: 0, none: 0 });
  expect((await details(other, "owner")).declineReasons).toEqual({ time: 0, place: 2, notThisTime: 0, none: 0 });
  // The same account's reply in one community neither shows in nor changes the other.
  expect((await details(url, "alice")).ownRsvp.declineReason).toBe("time");
  expect((await details(other, "alice")).ownRsvp.declineReason).toBe("place");
  // An account with no membership reads nothing, and another community's Meetup is not reachable through this one.
  expect((await app.request(url, { cookie: cookie("outsider") })).status).toBe(404);
  expect((await send("PUT", path() + "/" + other.split("/").pop() + "/rsvp", { ...no, declineReason: "time", expectedRsvpVersion: 1 }, "alice")).status).toBe(404);
  expect((await send("PUT", url + "/rsvp", { ...no, declineReason: "time" }, "outsider")).status).toBeGreaterThanOrEqual(400);
  expect((await details(other, "alice")).ownRsvp.declineReason).toBe("place");
});

it("lets a member change, clear and replace the reason, and drops it when the answer leaves No", async () => {
  const url = await propose(hybrid);
  const stored = () => app.db.select({ reason: meetupRsvp.declineReason }).from(meetupRsvp)
    .where(and(eq(meetupRsvp.memberId, members.get("alice") ?? ""), eq(meetupRsvp.meetupId, url.split("/").pop() ?? ""))).get()?.reason;
  expect((await reply(url, "alice", { declineReason: "time" })).status).toBe(200);
  expect(stored()).toBe("time");
  expect((await reply(url, "alice", { expectedRsvpVersion: 1, declineReason: "place" })).status).toBe(200);
  expect((await details(url, "host")).declineReasons).toEqual({ time: 0, place: 1, notThisTime: 0, none: 0 });
  expect((await reply(url, "alice", { expectedRsvpVersion: 2, declineReason: null })).status).toBe(200);
  expect((await details(url, "host")).declineReasons).toEqual({ time: 0, place: 0, notThisTime: 0, none: 1 });
  expect((await reply(url, "alice", { expectedRsvpVersion: 3, declineReason: "not-this-time" })).status).toBe(200);
  expect((await reply(url, "alice", {
    expectedRsvpVersion: 4, answer: "yes", participationMode: "online", declineReason: null,
  })).status).toBe(200);
  expect(stored()).toBeNull();
  expect(await details(url, "alice")).toMatchObject({ ownRsvp: { answer: "yes", declineReason: null } });
  expect(await details(url, "host")).toMatchObject({
    counts: { yes: 1, no: 0 }, declineReasons: { time: 0, place: 0, notThisTime: 0, none: 0 },
  });
  expect((await reply(url, "alice", { expectedRsvpVersion: 5, declineReason: "time" })).status).toBe(200);
  expect((await reply(url, "alice", { expectedRsvpVersion: 6, answer: null, declineReason: null })).status).toBe(200);
  expect(stored()).toBeNull();
  expect((await details(url, "host")).declineReasons).toEqual({ time: 0, place: 0, notThisTime: 0, none: 0 });
});

it("saves a body from an older tab that omits the reason, and replays it", async () => {
  const url = await propose();
  const older = { proposalRevision: 1, expectedRsvpVersion: 0, answer: "no", participationMode: null };
  const key = randomUUID();
  expect((await send("PUT", url + "/rsvp", older, "alice", key)).status).toBe(200);
  expect((await send("PUT", url + "/rsvp", older, "alice", key)).status).toBe(200);
  expect((await send("PUT", url + "/rsvp", { ...no, declineReason: null }, "alice", key)).status).toBe(200);
  expect((await send("PUT", url + "/rsvp", { ...no, declineReason: "time" }, "alice", key)).status).toBe(409);
  expect((await details(url, "alice")).ownRsvp).toMatchObject({ answer: "no", declineReason: null, version: 1 });
});

it("replays a retried save and conflicts when the same key carries a different reason", async () => {
  const url = await propose();
  const key = randomUUID();
  const saves = await Promise.all([
    reply(url, "alice", { declineReason: "time" }, key),
    reply(url, "alice", { declineReason: "time" }, key),
  ]);
  expect(saves.map(({ status }) => status)).toEqual([200, 200]);
  expect((await details(url, "alice")).ownRsvp).toMatchObject({ declineReason: "time", version: 1 });
  expect((await reply(url, "alice", { declineReason: "place" }, key)).status).toBe(409);
  expect((await details(url, "alice")).ownRsvp).toMatchObject({ declineReason: "time", version: 1 });
});
