import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import {
  meetupDetailSchema, meetupFeedbackMaxLength, meetupWriteResultSchema, saveMeetupFeedbackSchema,
} from "../../../../libs/contracts/src/meetup.js";
import { directBlock, directConversation } from "#direct-messages/api";
import { meetup, meetupFeedback, meetupMutation, meetupRsvp } from "../db/schema.js";
import { openTestApp } from "../testing/test-app.js";
import { membership, user } from "#platform/api/schema";
import type { TestApp } from "../testing/test-app.js";

const people = ["owner", "host", "alice", "bob", "carol", "dave", "outsider"] as const;
type Person = typeof people[number];

let app: TestApp;
let communityId: string;
let otherId: string;
const cookies = new Map<Person, string>();
const members = new Map<Person, string>();

const cookie = (person: Person) => cookies.get(person) ?? "";
const path = (id = communityId) => "/api/communities/" + id + "/meetups";
const schedule = {
  title: "Garden walk", description: "", localStart: "2040-01-15T15:00", planningZone: "America/New_York",
  utcOffsetMinutes: -300, durationMinutes: 60, mode: "in-person", location: "Old gate",
};

function member(person: Person) {
  return members.get(person) ?? "";
}

async function createCommunity(name: string) {
  const response = await app.request("/api/communities", {
    cookie: cookie("owner"), headers: { "idempotency-key": randomUUID() },
    json: { name, purpose: "Make plans", guidelines: "Be kind", displayName: "Owner", theme: "grove" },
  });
  expect(response.status).toBe(201);
  return communitySchema.parse(await response.json()).id;
}

beforeAll(async () => {
  app = await openTestApp();
  for (const person of people) {
    const email = `feedback-${person}@example.test`;
    await app.register(email);
    cookies.set(person, await app.signIn(email));
  }
  communityId = await createCommunity("Feedback community");
  otherId = await createCommunity("Other feedback community");
  for (const person of ["host", "alice", "bob", "carol", "dave"] as const) {
    const account = app.db.select({ id: user.id }).from(user).where(eq(user.email, `feedback-${person}@example.test`)).get();
    if (!account) throw new Error("Missing fixture account");
    members.set(person, randomUUID());
    app.db.insert(membership).values({
      id: member(person), communityId, accountId: account.id, displayName: person, role: "member", createdAt: new Date(),
    }).run();
  }
});
afterAll(async () => app?.close());

function send(method: string, url: string, json: object, person: Person, key = randomUUID()) {
  return app.request(url, { method, json, cookie: cookie(person), headers: { "idempotency-key": key } });
}

async function details(url: string, person: Person) {
  const response = await app.request(url, { cookie: cookie(person) });
  expect(response.status).toBe(200);
  return meetupDetailSchema.parse(await response.json());
}

/** Proposes, collects replies, confirms, and moves the start into the past. */
async function startedMeetup(answers: Partial<Record<Person, "yes" | "maybe" | "no">> = { alice: "yes" }) {
  const created = await send("POST", path(), schedule, "host");
  expect(created.status).toBe(201);
  const id = meetupWriteResultSchema.parse(await created.json()).id;
  const url = path() + "/" + id;
  for (const [person, answer] of Object.entries(answers)) {
    const who = people.find((candidate) => candidate === person);
    if (!who) throw new Error("Unknown person");
    const reply = await send("PUT", url + "/rsvp", {
      proposalRevision: 1, expectedRsvpVersion: 0, answer, participationMode: null, shareAttendance: false,
    }, who);
    expect(reply.status).toBe(200);
  }
  expect((await send("POST", url + "/confirm", { expectedVersion: 1 }, "host")).status).toBe(200);
  app.db.update(meetup).set({ startAt: new Date(Date.now() - 60_000) }).where(eq(meetup.id, id)).run();
  return { id, url };
}

function save(url: string, person: Person, body: string | null, expectedVersion = 0, key = randomUUID()) {
  return send("PUT", url + "/feedback", { body, expectedVersion }, person, key);
}

function block(blocker: Person, other: Person) {
  const [low, high] = [member(blocker), member(other)].sort();
  if (!low || !high) throw new Error("Missing members");
  const conversationId = randomUUID();
  app.db.insert(directConversation).values({
    id: conversationId, communityId, lowMemberId: low, highMemberId: high, createdById: member(blocker),
    createOperationKey: randomUUID(), createFingerprint: "x", createdAt: new Date(), lastActivityAt: new Date(),
  }).run();
  app.db.insert(directBlock).values({ communityId, conversationId, blockerId: member(blocker), createdAt: new Date() }).run();
  return () => {
    app.db.delete(directBlock).where(eq(directBlock.conversationId, conversationId)).run();
    app.db.delete(directConversation).where(eq(directConversation.id, conversationId)).run();
  };
}

it("validates feedback bodies", () => {
  expect(saveMeetupFeedbackSchema.parse({ body: "  Lovely  ", expectedVersion: 0 }).body).toBe("Lovely");
  expect(saveMeetupFeedbackSchema.parse({ body: null, expectedVersion: 2 }).body).toBeNull();
  for (const bad of [
    { body: "   ", expectedVersion: 0 }, { body: "", expectedVersion: 0 }, { body: "x".repeat(meetupFeedbackMaxLength + 1), expectedVersion: 0 },
    { body: "ok", expectedVersion: -1 }, { body: "ok" }, { body: "ok", expectedVersion: 0, extra: true },
  ]) expect(saveMeetupFeedbackSchema.safeParse(bad).success).toBe(false);
});

it("lets the author send, edit, and delete a note that only the organizer and author read", async () => {
  const { url } = await startedMeetup({ alice: "yes", bob: "no" });
  expect((await details(url, "alice")).feedback).toEqual({ role: "author", note: null, canWrite: true });
  expect((await details(url, "host")).feedback).toEqual({ role: "organizer", notes: [] });
  expect((await save(url, "alice", "  Great walk\nthanks  ")).status).toBe(200);
  const first = await details(url, "alice");
  expect(first.feedback).toMatchObject({ role: "author", canWrite: true, note: { body: "Great walk\nthanks", version: 1 } });
  expect((await details(url, "host")).feedback).toMatchObject({
    role: "organizer", notes: [{ authorDisplayName: "alice", body: "Great walk\nthanks" }],
  });
  // A reply of No may also write; a member who never replied, an owner who is not the organizer, and a stranger read nothing.
  expect((await save(url, "bob", "Could not make it, sorry")).status).toBe(200);
  expect((await details(url, "dave")).feedback).toBeNull();
  expect((await details(url, "owner")).feedback).toBeNull();
  expect((await save(url, "dave", "Hi")).status).toBe(409);
  expect((await save(url, "owner", "Hi")).status).toBe(409);
  expect((await save(url, "host", "Hi")).status).toBe(409);
  expect((await details(url, "bob")).feedback).toMatchObject({ role: "author", note: { body: "Could not make it, sorry" } });
  expect((await app.request(url, { cookie: cookie("outsider") })).status).toBe(404);
  expect((await save(url, "outsider", "Hi")).status).toBeGreaterThanOrEqual(400);

  expect((await save(url, "alice", "Great walk, edited", 1)).status).toBe(200);
  expect((await details(url, "alice")).feedback).toMatchObject({ note: { body: "Great walk, edited", version: 2 } });
  const stale = await save(url, "alice", "Again", 1);
  expect(stale.status).toBe(409);
  expect(await stale.json()).toMatchObject({ code: "MEETUP_STALE" });
  expect((await save(url, "alice", "Again", 0)).status).toBe(409);
  expect((await save(url, "alice", null, 1)).status).toBe(409);

  expect((await save(url, "alice", null, 2)).status).toBe(200);
  expect((await details(url, "alice")).feedback).toEqual({ role: "author", note: null, canWrite: true });
  expect((await save(url, "alice", null, 0)).status).toBe(409);
  expect((await details(url, "host")).feedback).toMatchObject({ notes: [{ authorDisplayName: "bob" }] });
});

it("refuses feedback before the start and on proposed or cancelled Meetups", async () => {
  const created = await send("POST", path(), schedule, "host");
  const id = meetupWriteResultSchema.parse(await created.json()).id;
  const url = path() + "/" + id;
  expect((await send("PUT", url + "/rsvp", {
    proposalRevision: 1, expectedRsvpVersion: 0, answer: "yes", participationMode: null, shareAttendance: false,
  }, "alice")).status).toBe(200);
  expect((await details(url, "host")).feedback).toBeNull();
  expect((await details(url, "alice")).feedback).toBeNull();
  expect((await save(url, "alice", "Early")).status).toBe(409);
  expect((await send("POST", url + "/confirm", { expectedVersion: 1 }, "host")).status).toBe(200);
  expect((await save(url, "alice", "Still early")).status).toBe(409);
  app.db.update(meetup).set({ startAt: new Date(Date.now() - 60_000) }).where(eq(meetup.id, id)).run();
  expect((await save(url, "alice", "Now")).status).toBe(200);

  const cancelled = await startedMeetup();
  app.db.update(meetup).set({ status: "cancelled" }).where(eq(meetup.id, cancelled.id)).run();
  expect((await details(cancelled.url, "alice")).feedback).toBeNull();
  expect((await save(cancelled.url, "alice", "Too late")).status).toBe(409);
  const proposed = await startedMeetup();
  app.db.update(meetup).set({ status: "proposed" }).where(eq(meetup.id, proposed.id)).run();
  expect((await details(proposed.url, "alice")).feedback).toBeNull();
  expect((await save(proposed.url, "alice", "Never confirmed")).status).toBe(409);
});

it("keeps retries safe", async () => {
  const { url } = await startedMeetup();
  const key = randomUUID();
  expect((await save(url, "alice", "Once", 0, key)).status).toBe(200);
  expect((await save(url, "alice", "Once", 0, key)).status).toBe(200);
  expect((await save(url, "alice", "Different", 0, key)).status).toBe(409);
  expect((await details(url, "alice")).feedback).toMatchObject({ note: { body: "Once", version: 1 } });
  const removal = randomUUID();
  expect((await save(url, "alice", null, 1, removal)).status).toBe(200);
  expect((await save(url, "alice", null, 1, removal)).status).toBe(200);
});

it("hides a blocked author's note from the organizer and stops writing but allows deleting", async () => {
  for (const [blocker, other] of [["host", "alice"], ["alice", "host"]] as const) {
    const { url, id } = await startedMeetup();
    expect((await save(url, "alice", "Honest thoughts")).status).toBe(200);
    const unblock = block(blocker, other);
    expect((await details(url, "host")).feedback).toEqual({ role: "organizer", notes: [] });
    expect((await details(url, "alice")).feedback).toMatchObject({ canWrite: false, note: { body: "Honest thoughts" } });
    expect((await save(url, "alice", "Edited", 1)).status).toBe(409);
    unblock();
    expect((await details(url, "host")).feedback).toMatchObject({ notes: [{ body: "Honest thoughts" }] });
    const again = block(blocker, other);
    expect((await save(url, "alice", null, 1)).status).toBe(200);
    expect(app.db.select().from(meetupFeedback).where(eq(meetupFeedback.meetupId, id)).all()).toEqual([]);
    again();
  }
  const { url } = await startedMeetup();
  const unblock = block("host", "alice");
  expect((await save(url, "alice", "Blocked")).status).toBe(409);
  unblock();
});

it("stops writing when the organizer has left but keeps the author's note readable and deletable", async () => {
  const { url } = await startedMeetup({ carol: "yes" });
  expect((await save(url, "carol", "Before leaving")).status).toBe(200);
  app.db.update(membership).set({ status: "revoked" }).where(eq(membership.id, member("host"))).run();
  expect((await details(url, "carol")).feedback).toMatchObject({ canWrite: false, note: { body: "Before leaving" } });
  expect((await save(url, "carol", "After", 1)).status).toBe(409);
  expect((await save(url, "carol", null, 1)).status).toBe(200);
  app.db.update(membership).set({ status: "active" }).where(eq(membership.id, member("host"))).run();
});

it("still shows the organizer a note whose author has left, under the name they wrote with", async () => {
  const { url } = await startedMeetup({ dave: "maybe" });
  expect((await save(url, "dave", "From dave")).status).toBe(200);
  app.db.update(membership).set({ status: "revoked" }).where(eq(membership.id, member("dave"))).run();
  expect((await details(url, "host")).feedback).toMatchObject({ notes: [{ authorDisplayName: "dave", body: "From dave" }] });
  app.db.update(membership).set({ status: "active" }).where(eq(membership.id, member("dave"))).run();
});

it("orders notes by when they were first sent", async () => {
  const { url } = await startedMeetup({ alice: "yes", bob: "yes", carol: "yes" });
  for (const person of ["carol", "alice", "bob"] as const) {
    expect((await save(url, person, "From " + person)).status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  const feedback = (await details(url, "host")).feedback;
  expect(feedback?.role === "organizer" ? feedback.notes.map((note) => note.authorDisplayName) : []).toEqual(["carol", "alice", "bob"]);
});

it("scopes feedback to its community", async () => {
  const { id, url } = await startedMeetup();
  expect((await save(url, "alice", "Mine")).status).toBe(200);
  expect((await app.request(path(otherId) + "/" + id, { cookie: cookie("owner") })).status).toBe(404);
  expect((await save(path(otherId) + "/" + id, "owner", "Elsewhere")).status).toBe(404);
  expect((await save(path(otherId) + "/" + id, "alice", "Elsewhere")).status).toBeGreaterThanOrEqual(400);
  expect((await details(url, "owner")).feedback).toBeNull();
});

it("refuses a time change once a Meetup has feedback", async () => {
  const created = await send("POST", path(), schedule, "host");
  const id = meetupWriteResultSchema.parse(await created.json()).id;
  const url = path() + "/" + id;
  app.db.insert(meetupFeedback).values({
    communityId, meetupId: id, authorId: member("alice"), body: "Early note", version: 1, createdAt: new Date(), updatedAt: new Date(),
  }).run();
  const moved = await send("PATCH", url, { ...schedule, localStart: "2040-01-16T15:00", expectedVersion: 1 }, "host");
  expect(moved.status).toBe(400);
  expect(await moved.json()).toMatchObject({
    fieldErrors: { localStart: ["This meetup has private feedback, so its time can’t change. Use Meet again to plan another meetup."] },
  });
  expect((await send("PATCH", url, { ...schedule, title: "Renamed", expectedVersion: 1 }, "host")).status).toBe(200);
});

it("removes feedback with its Meetup", () => {
  const id = randomUUID();
  app.db.insert(meetup).values({
    id, communityId, organizerId: member("host"), title: "Gone", description: "", startAt: new Date(), planningZone: "UTC",
    durationMinutes: 60, mode: "online", location: "", meetingUrl: "https://meet.example.test/x", createOperationKey: randomUUID(),
    createFingerprint: "x", createdAt: new Date(), updatedAt: new Date(),
  }).run();
  app.db.insert(meetupFeedback).values({
    communityId, meetupId: id, authorId: member("alice"), body: "Bye", version: 1, createdAt: new Date(), updatedAt: new Date(),
  }).run();
  app.db.delete(meetupRsvp).where(eq(meetupRsvp.meetupId, id)).run();
  app.db.delete(meetupMutation).where(eq(meetupMutation.meetupId, id)).run();
  app.db.delete(meetup).where(and(eq(meetup.communityId, communityId), eq(meetup.id, id))).run();
  expect(app.db.select().from(meetupFeedback).where(eq(meetupFeedback.meetupId, id)).all()).toEqual([]);
});
