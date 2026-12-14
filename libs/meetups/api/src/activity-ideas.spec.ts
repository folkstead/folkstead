import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { meetupPrioritiesSchema, meetupWriteResultSchema } from "#contracts/meetup";
import { areaSourcesFrom, CommunitiesModule } from "#communities/api";
import { communityHomeSchema } from "#communities/contracts";
import { MemberLifecycle, memberExtensions } from "#platform/api";
import { community, membership } from "#platform/api/schema";
import { openFeatureTestApp } from "#platform/api-testing";
import type { FeatureTestApp } from "#platform/api-testing";
import { activityIdeasLifecycle } from "./activity-ideas-lifecycle.js";
import { MeetupsAreaSource } from "./meetups-area-source.js";
import { MeetupsModule } from "./meetups.module.js";
import { quietMeetupChat } from "./quiet-meetup-chat.js";
import { activityIdea, activityIdeaInterest } from "./schema.js";

let app: FeatureTestApp;
let communityId: string;
let otherCommunityId: string;
let author: string;
let first: string;
let second: string;
let firstId: string;
let authorId: string;
let secondId: string;
let authorAccount: string;
const blockedPair = new Set<string>();
const ideas = (id = communityId) => "/api/communities/" + id + "/activity-ideas";
const meetupPath = () => "/api/communities/" + communityId + "/meetups";

beforeAll(async () => {
  app = await openFeatureTestApp((db, auth) => {
    const extensions = memberExtensions({
      blocks: { blockedWith: (_db, community, member) => community === communityId && blockedPair.has(member)
        ? new Set([...blockedPair].filter((id) => id !== member)) : new Set() },
      lifecycle: [activityIdeasLifecycle],
    });
    const meetups = MeetupsModule.register(db, auth, quietMeetupChat(), extensions);
    return [meetups, CommunitiesModule.register(db, auth, tmpdir(), areaSourcesFrom([meetups], [MeetupsAreaSource]))];
  });
  authorAccount = app.register("ideas-author@example.test");
  const firstAccount = app.register("ideas-first@example.test");
  const secondAccount = app.register("ideas-second@example.test");
  author = app.signIn("ideas-author@example.test");
  first = app.signIn("ideas-first@example.test");
  second = app.signIn("ideas-second@example.test");
  communityId = app.createCommunity(authorAccount, "Activity ideas", "Idea author");
  otherCommunityId = app.createCommunity(authorAccount, "Other community");
  firstId = app.join(communityId, firstAccount, "First volunteer");
  secondId = app.join(communityId, secondAccount, "Second volunteer");
  app.join(otherCommunityId, firstAccount, "Other profile");
  const authorRow = app.db.select({ id: membership.id }).from(membership).where(eq(membership.communityId, communityId))
    .all().find(({ id }) => id !== firstId && id !== secondId);
  if (!authorRow) throw new Error("Missing idea author membership.");
  authorId = authorRow.id;
});

afterAll(async () => app?.close());

function send(path: string, cookie: string, json: object, method = "POST", key = randomUUID()) {
  return app.request(path, { cookie, method, json, headers: { "idempotency-key": key } });
}

async function post(title: string) {
  const response = await send(ideas(), author, { title, description: "Bring a notebook." });
  expect(response.status).toBe(201);
  return meetupWriteResultSchema.parse(await response.json()).id;
}

it("keeps interest private and permits exactly one volunteer to create a linked proposal", async () => {
  const id = await post("Sketch in the park");
  const url = ideas() + "/" + id;
  expect((await send(url + "/interest", first, { interested: true }, "PUT")).status).toBe(200);
  expect((await send(url + "/interest", first, { interested: true }, "PUT")).status).toBe(200);
  const response = await app.request(url, { cookie: second });
  const visible: unknown = await response.json();
  expect(visible).toMatchObject({ interestCount: 1, interested: false, version: 1 });
  expect(JSON.stringify(visible)).not.toContain(firstId);
  expect(JSON.stringify(visible)).not.toContain("First volunteer");

  const claim = (cookie: string, volunteering: boolean, expectedVersion: number) =>
    send(url + "/volunteer", cookie, { volunteering, expectedVersion }, "PUT");
  const [one, two] = await Promise.all([claim(first, true, 1), claim(second, true, 1)]);
  expect([one.status, two.status].sort()).toEqual([200, 409]);
  const winner = one.ok ? first : second;
  const loser = one.ok ? second : first;
  expect(await (one.ok ? two : one).json()).toMatchObject({ code: "ACTIVITY_IDEA_ORGANIZER_TAKEN" });
  expect((await claim(winner, true, 1)).status).toBe(200);
  expect((await claim(loser, false, 2)).status).toBe(409);
  expect((await send(url + "/close", winner, { expectedVersion: 2 })).status).toBe(404);
  expect((await app.request(ideas(otherCommunityId) + "/" + id, { cookie: first })).status).toBe(404);

  const schedule = {
    title: "Park sketching", description: "Bring a notebook.",
    localStart: "2040-04-15T15:00", planningZone: "UTC", utcOffsetMinutes: 0,
    durationMinutes: 60, mode: "in-person", location: "Park shelter",
  };
  // The same volunteer can step back and offer again while another tab still has the original form open.
  expect((await claim(winner, false, 2)).status).toBe(200);
  expect((await claim(winner, false, 2)).status).toBe(409);
  expect((await claim(winner, true, 3)).status).toBe(200);
  expect((await claim(winner, true, 1)).status).toBe(409);
  expect((await send(url + "/proposal", winner, { ...schedule, expectedVersion: 2 })).status).toBe(409);
  expect(await (await app.request(meetupPath(), { cookie: author })).json()).toMatchObject({ items: [] });
  const proposal = { ...schedule, expectedVersion: 4 };
  const key = randomUUID();
  expect((await send(url + "/proposal", loser, proposal)).status).toBe(404);
  expect((await send(url + "/proposal", winner, { ...proposal, localStart: "2000-01-01T00:00" })).status).toBe(400);
  const writes = await Promise.all([send(url + "/proposal", winner, proposal, "POST", key), send(url + "/proposal", winner, proposal)]);
  const [saved, retried] = await Promise.all(writes.map(async (result) => {
    expect(result.status).toBe(201);
    return meetupWriteResultSchema.parse(await result.json());
  }));
  expect(saved).toBeDefined();
  expect(retried).toEqual(saved);
  if (!saved) throw new Error("Expected a saved proposal.");
  expect((await send(url + "/proposal", winner, { ...proposal, title: "Changed" }, "POST", key)).status).toBe(409);
  expect((await send(url + "/close", author, { expectedVersion: 4 })).status).toBe(409);
  expect((await send(url + "/interest", first, { interested: false }, "PUT")).status).toBe(409);
  expect(await (await app.request(url, { cookie: second })).json()).toMatchObject({ state: "converted", meetupId: saved.id });
  expect(await (await app.request(meetupPath() + "/" + saved.id, { cookie: author })).json()).toMatchObject({
    status: "proposed", counts: { yes: 0, maybe: 0, no: 0 }, ownRsvp: { answer: null }, sourceIdea: { id, title: "Sketch in the park" },
  });
  expect(await (await app.request(meetupPath(), { cookie: author })).json()).toMatchObject({ items: [{ id: saved.id }] });

  blockedPair.add(authorId).add(winner === first ? firstId : secondId);
  try {
    expect((await send(url + "/proposal", winner, proposal, "POST", key)).status).toBe(404);
    const meetup = await app.request(meetupPath() + "/" + saved.id, { cookie: winner });
    expect(meetup.status).toBe(200);
    expect(await meetup.json()).not.toHaveProperty("sourceIdea");
  } finally {
    blockedPair.clear();
  }
});

async function priorities(cookie = author, id = communityId) {
  const response = await app.request("/api/communities/" + id + "/home", { cookie });
  expect(response.status).toBe(200);
  const entry = communityHomeSchema.parse(await response.json()).areas.find((area) => area.id === "meetups");
  return entry ? meetupPrioritiesSchema.parse(entry.data) : undefined;
}

it("ranks only open ideas with interest on Home and closes an idea at its 30-day deadline", async () => {
  const title = "Bring a board game";
  const id = await post(title);
  const url = ideas() + "/" + id;
  const dates = app.db.select({ createdAt: activityIdea.createdAt, expiresAt: activityIdea.expiresAt })
    .from(activityIdea).where(eq(activityIdea.id, id)).get();
  expect(dates && dates.expiresAt.getTime() - dates.createdAt.getTime()).toBe(30 * 24 * 60 * 60 * 1_000);
  expect(await priorities()).toMatchObject({ nextConfirmed: null, changeNotices: [] });
  expect((await priorities())?.gainingInterest).toBeUndefined();
  expect((await send(url + "/interest", first, { interested: true }, "PUT")).status).toBe(200);
  const closed = await post("Close this one");
  const closedUrl = ideas() + "/" + closed;
  expect((await send(closedUrl + "/interest", second, { interested: true }, "PUT")).status).toBe(200);
  expect((await send(url + "/interest", second, { interested: true }, "PUT")).status).toBe(200);
  expect((await priorities())?.gainingInterest).toEqual([
    { id, title, interestCount: 2 }, { id: closed, title: "Close this one", interestCount: 1 },
  ]);
  expect((await priorities(first, otherCommunityId))?.gainingInterest).toBeUndefined();
  expect((await send(closedUrl + "/close", author, { expectedVersion: 1 })).status).toBe(200);
  expect((await send(closedUrl + "/close", author, { expectedVersion: 1 })).status).toBe(200);
  expect((await send(closedUrl + "/close", author, { expectedVersion: 2 })).status).toBe(409);
  expect((await send(closedUrl + "/close", second, { expectedVersion: 1 })).status).toBe(404);
  expect((await send(closedUrl + "/volunteer", second, { expectedVersion: 2, volunteering: true }, "PUT")).status).toBe(409);
  app.db.update(activityIdea).set({ expiresAt: new Date() }).where(eq(activityIdea.id, id)).run();
  expect(await (await app.request(url, { cookie: first })).json()).toMatchObject({ state: "expired", canOrganize: false });
  expect((await send(url + "/interest", first, { interested: false }, "PUT")).status).toBe(409);
  expect((await send(url + "/close", author, { expectedVersion: 1 })).status).toBe(409);
  expect((await priorities())?.gainingInterest).toBeUndefined();
});

it("honors blocks, suspension, departure and the Meetups switch", async () => {
  const id = await post("A riverside walk");
  const url = ideas() + "/" + id;
  expect((await send(url + "/volunteer", first, { expectedVersion: 1, volunteering: true }, "PUT")).status).toBe(200);
  expect((await send(url + "/interest", first, { interested: true }, "PUT")).status).toBe(200);
  blockedPair.add(authorId).add(firstId);
  try {
    expect((await app.request(url, { cookie: first })).status).toBe(404);
    expect((await send(url + "/interest", first, { interested: false }, "PUT")).status).toBe(404);
    expect((await priorities(first))?.gainingInterest).toBeUndefined();
    expect(await (await app.request(url, { cookie: second })).json()).toMatchObject({ canOrganize: true, organizerName: null });
    expect((await send(url + "/volunteer", second, { expectedVersion: 2, volunteering: true }, "PUT")).status).toBe(200);
  } finally {
    blockedPair.clear();
  }
  const lifecycle = new MemberLifecycle([activityIdeasLifecycle]);
  app.db.update(community).set({ featureSwitches: '{"meetups":"off"}' }).where(eq(community.id, communityId)).run();
  try {
    expect((await app.request(url, { cookie: author })).status).toBe(404);
    expect((await send(url + "/close", author, { expectedVersion: 3 })).status).toBe(404);
    expect(await priorities()).toBeUndefined();
    app.db.transaction((tx) => {
      tx.update(membership).set({ status: "suspended" }).where(eq(membership.id, secondId)).run();
      lifecycle.suspended(tx, { communityId, membershipId: secondId });
    });
  } finally {
    app.db.update(community).set({ featureSwitches: "{}" }).where(eq(community.id, communityId)).run();
  }
  expect((await app.request(ideas(), { cookie: second })).status).toBe(404);
  expect(await (await app.request(url, { cookie: author })).json()).toMatchObject({ canOrganize: true, organizerName: null, version: 4 });
  app.db.transaction((tx) => {
    tx.update(membership).set({ status: "revoked" }).where(eq(membership.id, firstId)).run();
    lifecycle.left(tx, { communityId, membershipId: firstId });
  });
  expect((await app.request(url, { cookie: first })).status).toBe(404);
  expect((await app.request(ideas(otherCommunityId), { cookie: first })).status).toBe(200);
  expect(await (await app.request(url, { cookie: author })).json()).toMatchObject({ interestCount: 0 });
  app.db.transaction((tx) => lifecycle.accountDeleted(tx, authorAccount));
  expect((await app.request(url, { cookie: author })).status).toBe(404);
  expect(app.db.select().from(activityIdeaInterest).where(eq(activityIdeaInterest.ideaId, id)).all()).toEqual([]);
});
