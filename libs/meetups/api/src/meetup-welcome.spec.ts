import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { z } from "zod";
import { meetupWriteResultSchema } from "#contracts/meetup";
import { memberExtensions, placeholderEmail } from "#platform/api";
import { openFeatureTestApp } from "#platform/api-testing";
import type { FeatureTestApp } from "#platform/api-testing";
import { membership, user } from "#platform/api/schema";
import { MeetupsModule } from "./meetups.module.js";
import { quietMeetupChat } from "./quiet-meetup-chat.js";
import { meetup, meetupAttendanceSharing } from "./schema.js";

const names = ["Organizer", "Mae", "Tess", "Cal", "Nora", "Outsider"] as const;
type Person = typeof names[number];
const accounts = new Map<Person, { accountId: string; cookie: string; memberId: string }>();
const blocked = new Set<string>();
let app: FeatureTestApp;
let communityId: string;
let otherCommunity: string;
const schedule = {
  title: "Garden walk", description: "", localStart: "2040-01-15T15:00", planningZone: "UTC",
  utcOffsetMinutes: 0, durationMinutes: 60, mode: "in-person", location: "Old gate", arrivalNote: "Look for the blue flag.",
};

function person(name: Person) {
  const result = accounts.get(name);
  if (!result) throw new Error(`Missing fixture for ${name}`);
  return result;
}

beforeAll(async () => {
  app = await openFeatureTestApp((db, auth) => [MeetupsModule.register(db, auth, quietMeetupChat(), memberExtensions({
    blocks: { blockedWith: (_db, _community, viewerId) => new Set(viewerId === person("Mae").memberId
      ? blocked : blocked.has(viewerId) ? [person("Mae").memberId] : []) },
  }))]);
  for (const name of names) {
    const email = `welcome-${name.toLowerCase()}@example.test`;
    const accountId = app.register(email);
    accounts.set(name, { accountId, cookie: app.signIn(email), memberId: "" });
  }
  communityId = app.createCommunity(person("Organizer").accountId, "Welcome garden");
  otherCommunity = app.createCommunity(person("Organizer").accountId, "Other garden");
  for (const name of ["Mae", "Tess", "Cal", "Nora"] as const) {
    const member = person(name);
    member.memberId = app.join(communityId, member.accountId, name);
    app.join(otherCommunity, member.accountId, `${name} in the other garden`);
    app.db.insert(meetupAttendanceSharing).values({ communityId, memberId: member.memberId, shown: false }).run();
  }
});
afterAll(async () => app?.close());

function send(method: string, url: string, json: object, who: Person, key: string = randomUUID()) {
  return app.request(url, { method, json, cookie: person(who).cookie, headers: { "idempotency-key": key } });
}

function reply(url: string, who: Person, answer: "yes" | "maybe" | "no", version = 0, participationMode: "online" | "in-person" | null = null) {
  return send("PUT", url + "/rsvp", { proposalRevision: 1, expectedRsvpVersion: version, answer, participationMode, declineReason: null }, who);
}

async function create(overrides: object = {}, participationMode: "online" | "in-person" | null = null, confirmed = true, community = communityId) {
  const response = await send("POST", `/api/communities/${community}/meetups`, { ...schedule, ...overrides }, "Organizer");
  expect(response.status).toBe(201);
  const { id } = meetupWriteResultSchema.parse(await response.json());
  const url = `/api/communities/${community}/meetups/${id}`;
  for (const name of ["Mae", "Tess", "Cal", "Nora"] as const) {
    expect((await reply(url, name, name === "Nora" ? "maybe" : "yes", 0, participationMode)).status).toBe(200);
  }
  if (confirmed) expect((await send("POST", url + "/confirm", { expectedVersion: 1 }, "Organizer")).status).toBe(200);
  return { id, url };
}

const detailShape = z.object({ arrivalNote: z.string(), attendees: z.array(z.unknown()), welcome: z.object({
  canParticipate: z.boolean(), volunteering: z.boolean(), ended: z.boolean(),
  volunteers: z.array(z.object({ id: z.uuid(), displayName: z.string() })),
  incoming: z.array(z.object({ id: z.uuid(), displayName: z.string() })),
  greeting: z.object({ id: z.uuid(), role: z.enum(["requester", "volunteer"]), status: z.enum(["pending", "accepted"]), displayName: z.string() }).nullable(),
}).nullable() });

async function detail(url: string, who: Person) {
  const response = await app.request(url, { cookie: person(who).cookie });
  expect(response.status).toBe(200);
  return detailShape.parse(await response.json());
}

function change(url: string, who: Person, input: object, key?: string) {
  return send("PUT", url + "/welcome", { proposalRevision: 1, ...input }, who, key);
}

async function volunteer(url: string) {
  expect((await change(url, "Mae", { action: "volunteer", shareName: true })).status).toBe(200);
  const offer = (await detail(url, "Tess")).welcome?.volunteers[0];
  expect(offer?.displayName).toBe("Mae");
  if (!offer) throw new Error("Expected Mae’s offer");
  return offer.id;
}

async function request(url: string, who: "Tess" | "Cal", offerId: string) {
  expect((await change(url, who, { action: "request", offerId, shareName: true })).status).toBe(200);
  const greeting = (await detail(url, who)).welcome?.greeting;
  expect(greeting).toMatchObject({ role: "requester", status: "pending", displayName: "Mae" });
  if (!greeting) throw new Error("Expected a pending greeting");
  return greeting.id;
}

it("shares names only at the chosen step and accepts just one competing request", async () => {
  const { url } = await create();
  expect((await change(url, "Mae", { action: "volunteer" })).status).toBe(400);
  const offerId = await volunteer(url);
  expect((await change(url, "Tess", { action: "request", offerId, shareName: false })).status).toBe(400);
  const first = await request(url, "Tess", offerId);
  expect((await detail(url, "Cal")).welcome).toMatchObject({ greeting: null, incoming: [] });
  const second = await request(url, "Cal", offerId);
  expect((await detail(url, "Organizer")).welcome).toBeNull();
  expect((await detail(url, "Nora")).welcome).toBeNull();
  expect((await detail(url, "Tess")).attendees).toEqual([]);
  expect((await detail(url, "Mae")).welcome?.incoming.map((entry) => entry.displayName)).toEqual(["Tess", "Cal"]);
  expect((await change(url, "Organizer", { action: "accept", requestId: first })).status).toBe(409);
  expect((await change(url, "Cal", { action: "accept", requestId: first })).status).toBe(409);
  expect((await change(url.replace(communityId, otherCommunity), "Tess", { action: "cancel", requestId: first })).status).toBe(404);
  expect((await app.request(url, { cookie: person("Outsider").cookie })).status).toBe(404);
  const results = await Promise.all([first, second].map((requestId) => change(url, "Mae", { action: "accept", requestId })));
  expect(results.map(({ status }) => status).sort()).toEqual([200, 409]);
  const accepted = results[0]?.ok ? "Tess" : "Cal";
  const ended = accepted === "Tess" ? "Cal" : "Tess";
  expect((await detail(url, "Mae")).welcome?.greeting).toMatchObject({ role: "volunteer", status: "accepted", displayName: accepted });
  expect((await detail(url, accepted)).welcome?.greeting?.status).toBe("accepted");
  expect((await detail(url, ended)).welcome).toMatchObject({ greeting: null, ended: true });
  const acceptedId = accepted === "Tess" ? first : second;
  expect((await change(url, "Mae", { action: "cancel", requestId: acceptedId })).status).toBe(200);
  expect((await detail(url, "Mae")).welcome).toMatchObject({ greeting: null, volunteering: false, ended: false });
  expect((await detail(url, accepted)).welcome).toMatchObject({ greeting: null, volunteers: [], ended: true });
  expect((await detail(url, "Mae")).arrivalNote).toBe(schedule.arrivalNote);
});

it("keeps community identities independent and gives retries the original outcome", async () => {
  const { url } = await create();
  const other = await create({}, null, true, otherCommunity);
  const offerId = await volunteer(url);
  expect((await detail(other.url, "Tess")).welcome?.volunteers).toEqual([]);
  expect((await change(other.url, "Tess", { action: "request", offerId, shareName: true })).status).toBe(409);
  expect((await change(other.url, "Mae", { action: "volunteer", shareName: true })).status).toBe(200);
  expect((await detail(other.url, "Tess")).welcome?.volunteers[0]?.displayName).toBe("Mae in the other garden");
  const requestId = await request(url, "Tess", offerId);
  const key = randomUUID();
  expect((await change(url, "Tess", { action: "cancel", requestId }, key)).status).toBe(200);
  expect((await change(url, "Tess", { action: "cancel", requestId }, key)).status).toBe(200);
  expect((await change(url, "Tess", { action: "request", offerId, shareName: true }, key)).status).toBe(409);
  expect((await detail(url, "Tess")).welcome).toMatchObject({ greeting: null, ended: false });
  expect((await detail(url, "Mae")).welcome).toMatchObject({ volunteering: true, incoming: [], ended: true });
  expect((await change(url, "Mae", { action: "stop" })).status).toBe(200);
  const nextOffer = await volunteer(url);
  expect(nextOffer).not.toBe(offerId);
  expect((await change(url, "Tess", { action: "request", offerId, shareName: true })).status).toBe(409);
});

it("tells the requesters when their volunteer steps back without showing that notice to the volunteer", async () => {
  const { url } = await create();
  const offerId = await volunteer(url);
  await request(url, "Tess", offerId);
  await request(url, "Cal", offerId);
  expect((await change(url, "Mae", { action: "stop" })).status).toBe(200);
  expect((await detail(url, "Mae")).welcome).toMatchObject({ greeting: null, volunteering: false, incoming: [], ended: false });
  for (const who of ["Tess", "Cal"] as const) {
    expect((await detail(url, who)).welcome).toMatchObject({ greeting: null, volunteers: [], ended: true });
  }
});

it("keeps a greeting ended after the volunteer's email is verified again", async () => {
  const { url } = await create();
  const offerId = await volunteer(url);
  const requestId = await request(url, "Tess", offerId);
  expect((await change(url, "Mae", { action: "accept", requestId })).status).toBe(200);
  const account = eq(user.id, person("Mae").accountId);
  app.db.update(user).set({ emailVerified: false }).where(account).run();
  app.db.update(user).set({ emailVerified: true }).where(account).run();
  expect((await detail(url, "Tess")).welcome).toMatchObject({ greeting: null, volunteers: [], ended: true });
  expect((await detail(url, "Mae")).welcome).toMatchObject({ greeting: null, volunteering: false });
});

it("keeps a greeting when an admitted member changes between verified email and email-free access", async () => {
  const { url } = await create();
  const offerId = await volunteer(url);
  const requestId = await request(url, "Tess", offerId);
  expect((await change(url, "Mae", { action: "accept", requestId })).status).toBe(200);
  const { accountId } = person("Mae");
  const account = eq(user.id, accountId);
  try {
    app.db.update(user).set({ email: placeholderEmail(accountId), emailFree: true, emailVerified: false }).where(account).run();
    expect((await detail(url, "Mae")).welcome?.greeting?.status).toBe("accepted");
    app.db.update(user).set({ email: "welcome-mae@example.test", emailFree: false, emailVerified: true }).where(account).run();
    expect((await detail(url, "Tess")).welcome?.greeting?.status).toBe("accepted");
  } finally {
    app.db.update(user).set({ email: "welcome-mae@example.test", emailFree: false, emailVerified: true }).where(account).run();
  }
});

it("keeps a greeting ended after an email-free member loses and regains platform access", async () => {
  const { accountId } = person("Mae");
  const account = eq(user.id, accountId);
  app.db.update(user).set({ email: placeholderEmail(accountId), emailFree: true, emailVerified: false }).where(account).run();
  try {
    const { url } = await create();
    const offerId = await volunteer(url);
    const requestId = await request(url, "Tess", offerId);
    expect((await change(url, "Mae", { action: "accept", requestId })).status).toBe(200);
    app.db.update(user).set({ status: "suspended" }).where(account).run();
    app.db.update(user).set({ status: "active" }).where(account).run();
    expect((await detail(url, "Tess")).welcome).toMatchObject({ greeting: null, volunteers: [], ended: true });
    expect((await detail(url, "Mae")).welcome).toMatchObject({ greeting: null, volunteering: false });
  } finally {
    app.db.update(user).set({ status: "active", email: "welcome-mae@example.test", emailFree: false, emailVerified: true }).where(account).run();
  }
});

it("keeps the greeting through an arrival note edit and ends it on a changed RSVP or location", async () => {
  const { url } = await create();
  const offerId = await volunteer(url);
  const first = await request(url, "Tess", offerId);
  expect((await change(url, "Mae", { action: "accept", requestId: first })).status).toBe(200);
  expect((await send("PATCH", url, { ...schedule, expectedVersion: 2, arrivalNote: "Look for the green flag." }, "Organizer")).status).toBe(200);
  expect((await detail(url, "Tess")).welcome?.greeting?.status).toBe("accepted");
  expect((await reply(url, "Tess", "maybe", 1)).status).toBe(200);
  expect((await detail(url, "Mae")).welcome).toMatchObject({ greeting: null, ended: true });
  expect((await reply(url, "Tess", "yes", 2)).status).toBe(200);
  expect((await detail(url, "Tess")).welcome?.greeting).toBeNull();
  await request(url, "Tess", offerId);
  expect((await send("PATCH", url, { ...schedule, expectedVersion: 3, location: "West gate" }, "Organizer")).status).toBe(200);
  expect((await detail(url, "Mae")).welcome).toMatchObject({ canParticipate: false, greeting: null, ended: true });
});

it("honors current blocks, suspension, account access, and the Meetup eligibility window", async () => {
  const { url, id } = await create();
  const offerId = await volunteer(url);
  blocked.add(person("Tess").memberId);
  try {
    expect((await detail(url, "Tess")).welcome?.volunteers).toEqual([]);
    expect((await change(url, "Tess", { action: "request", offerId, shareName: true })).status).toBe(409);
  } finally {
    blocked.clear();
  }
  const pending = await request(url, "Tess", offerId);
  const mae = eq(membership.id, person("Mae").memberId);
  app.db.update(membership).set({ status: "suspended" }).where(mae).run();
  expect((await app.request(url, { cookie: person("Mae").cookie })).status).toBe(404);
  expect((await detail(url, "Tess")).welcome).toMatchObject({ greeting: null, ended: true });
  app.db.update(membership).set({ status: "active" }).where(mae).run();
  expect((await change(url, "Mae", { action: "accept", requestId: pending })).status).toBe(409);
  const anotherOffer = await volunteer(url);
  await request(url, "Cal", anotherOffer);
  const cal = eq(user.id, person("Cal").accountId);
  app.db.update(user).set({ status: "suspended" }).where(cal).run();
  app.db.update(user).set({ status: "active" }).where(cal).run();
  expect((await detail(url, "Cal")).welcome).toMatchObject({ greeting: null, ended: true });
  app.db.update(meetup).set({ startAt: new Date(Date.now() - 5 * 60_000) }).where(eq(meetup.id, id)).run();
  expect((await detail(url, "Mae")).welcome?.canParticipate).toBe(true);
  app.db.update(meetup).set({ startAt: new Date(Date.now() - 90 * 60_000) }).where(eq(meetup.id, id)).run();
  expect((await detail(url, "Mae")).welcome).toBeNull();
  expect((await change(url, "Mae", { action: "volunteer", shareName: true })).status).toBe(409);

  for (const testMeetup of [await create({}, null, false),
    await create({ mode: "online", location: "", arrivalNote: "", meetingUrl: "https://example.test/garden" }),
    await create({ mode: "hybrid", meetingUrl: "https://example.test/garden" }, "in-person")]) {
    expect((await detail(testMeetup.url, "Tess")).welcome).toBeNull();
    expect((await change(testMeetup.url, "Tess", { action: "volunteer", shareName: true })).status).toBe(409);
  }
});
