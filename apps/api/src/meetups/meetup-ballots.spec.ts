import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import {
  meetupBallotDetailSchema, meetupBallotListSchema, meetupBallotWriteResultSchema,
} from "../../../../libs/contracts/src/meetup-ballot.js";
import { meetupDetailSchema, meetupWriteResultSchema } from "../../../../libs/contracts/src/meetup.js";
import { meetup, meetupBallot, meetupBallotOption, meetupBallotResponse, meetupBallotSelection, meetupRsvp } from "../db/schema.js";
import { openTestApp } from "../testing/test-app.js";
import { membership, user } from "#platform/api/schema";
import type { TestApp } from "../testing/test-app.js";

let app: TestApp;
let owner: string;
let organizer: string;
let voter: string;
let voterTwo: string;
let outsider: string;
let communityId: string;
let secondId: string;
const ids = { organizer: "", voter: "", voterTwo: "", secondOrganizer: "", secondVoter: "" };
const accounts = { organizer: "", voter: "", voterTwo: "" };

async function createCommunity(name: string, displayName: string) {
  const response = await app.request("/api/communities", {
    cookie: owner, headers: { "idempotency-key": randomUUID() },
    json: { name, purpose: "Find times", guidelines: "Be kind", displayName, theme: "grove" },
  });
  expect(response.status).toBe(201);
  return communitySchema.parse(await response.json()).id;
}

function accountOf(email: string) {
  const account = app.db.select({ id: user.id }).from(user).where(eq(user.email, email)).get();
  if (!account) throw new Error("Missing fixture account");
  return account.id;
}

beforeAll(async () => {
  app = await openTestApp();
  const emails = ["ballot-owner", "ballot-organizer", "ballot-voter", "ballot-voter-two", "ballot-outsider"]
    .map((name) => name + "@example.test");
  for (const email of emails) await app.register(email);
  owner = await app.signIn("ballot-owner@example.test");
  organizer = await app.signIn("ballot-organizer@example.test");
  voter = await app.signIn("ballot-voter@example.test");
  voterTwo = await app.signIn("ballot-voter-two@example.test");
  outsider = await app.signIn("ballot-outsider@example.test");
  communityId = await createCommunity("Ballot community", "Community owner");
  secondId = await createCommunity("Second ballot community", "Other owner");
  accounts.organizer = accountOf("ballot-organizer@example.test");
  accounts.voter = accountOf("ballot-voter@example.test");
  accounts.voterTwo = accountOf("ballot-voter-two@example.test");
  Object.assign(ids, {
    organizer: randomUUID(), voter: randomUUID(), voterTwo: randomUUID(), secondOrganizer: randomUUID(), secondVoter: randomUUID(),
  });
  app.db.insert(membership).values([
    { id: ids.organizer, communityId, accountId: accounts.organizer, displayName: "Ballot organizer", role: "member", createdAt: new Date() },
    { id: ids.voter, communityId, accountId: accounts.voter, displayName: "Ballot voter", role: "member", createdAt: new Date() },
    { id: ids.voterTwo, communityId, accountId: accounts.voterTwo, displayName: "Second voter", role: "member", createdAt: new Date() },
    { id: ids.secondOrganizer, communityId: secondId, accountId: accounts.organizer, displayName: "Other organizer", role: "member", createdAt: new Date() },
    { id: ids.secondVoter, communityId: secondId, accountId: accounts.voter, displayName: "Other voter", role: "member", createdAt: new Date() },
  ]).run();
});
afterAll(async () => app?.close());

const path = (id = communityId) => "/api/communities/" + id + "/meetup-ballots";
const meetupPath = (id = communityId) => "/api/communities/" + id + "/meetups";
const first = { localStart: "2040-01-15T15:00", utcOffsetMinutes: -300 };
const second = { localStart: "2040-01-16T15:00", utcOffsetMinutes: -300 };
const third = { localStart: "2040-01-17T15:00", utcOffsetMinutes: -300 };
const ballot = {
  title: "Game night", description: "<script>plain text</script>", planningZone: "America/New_York",
  durationMinutes: 90, mode: "hybrid", options: [first, second, third],
};
const join = { location: "Community room", meetingUrl: "https://meet.example.test/room" };

function send(method: string, url: string, json: object, cookie = organizer, key = randomUUID()) {
  return app.request(url, { method, json, cookie, headers: { "idempotency-key": key } });
}

async function json(response: Response) {
  const value: unknown = await response.json();
  return value;
}

async function publish(json: object = ballot, cookie = organizer, scopedPath = path(), key = randomUUID()) {
  const response = await send("POST", scopedPath, json, cookie, key);
  expect(response.status).toBe(201);
  return scopedPath + "/" + meetupBallotWriteResultSchema.parse(await response.json()).id;
}

async function read(url: string, cookie = organizer) {
  const response = await app.request(url, { cookie });
  expect(response.status).toBe(200);
  return meetupBallotDetailSchema.parse(await response.json());
}

function optionIds(detail: { options: { id: string }[] }) {
  return detail.options.map(({ id }) => id);
}

function pick(detail: { options: { id: string }[] }, ...indexes: number[]) {
  return indexes.map((index) => {
    const option = detail.options[index];
    if (!option) throw new Error("Missing option " + index);
    return option.id;
  });
}

function vote(url: string, optionIds: string[], expectedVersion = 0, cookie = voter, key = randomUUID()) {
  return send("PUT", url + "/response", { optionIds, expectedVersion }, cookie, key);
}

let elapsed = 0;
function elapse(optionId: string) {
  app.db.update(meetupBallotOption).set({ startAt: new Date(Date.now() - (5 + ++elapsed) * 60_000) })
    .where(eq(meetupBallotOption.id, optionId)).run();
}

it("publishes a two-option or three-option ballot with fixed choices and a shared setup", async () => {
  const three = await read(await publish());
  expect(three).toMatchObject({
    title: "Game night", description: "<script>plain text</script>", mode: "hybrid", durationMinutes: 90,
    planningZone: "America/New_York", organizerDisplayName: "Ballot organizer", state: "open", version: 1,
    meetupId: null, ownResponse: { optionIds: [], version: 0 },
    canVote: false, canConvert: true, canCancel: true,
  });
  expect(three.options.map(({ startAt, votable, total }) => ({ startAt, votable, total }))).toEqual([
    { startAt: "2040-01-15T20:00:00.000Z", votable: true, total: 0 },
    { startAt: "2040-01-16T20:00:00.000Z", votable: true, total: 0 },
    { startAt: "2040-01-17T20:00:00.000Z", votable: true, total: 0 },
  ]);

  const url = await publish({ ...ballot, options: [third, first], description: undefined, mode: "online" });
  expect(await read(url, voter)).toMatchObject({
    description: "", mode: "online", canVote: true, canConvert: false, canCancel: false,
    options: [{ startAt: "2040-01-15T20:00:00.000Z" }, { startAt: "2040-01-17T20:00:00.000Z" }],
  });
  expect(app.db.select().from(meetupBallotOption).where(eq(meetupBallotOption.ballotId, three.id)).all()).toHaveLength(3);
  // Choices are fixed once published.
  expect((await send("PATCH", url, { title: "Changed" })).status).toBe(404);
  expect((await send("PUT", url, ballot)).status).toBe(404);
});

it("rejects too few or many options, duplicates, past times, missing wall times and ambiguous wall times", async () => {
  const post = (json: object, cookie = organizer) => send("POST", path(), json, cookie);
  const invalid = async (json: object, field = "options") => {
    const response = await post(json);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "INVALID_INPUT", fieldErrors: { [field]: [expect.any(String)] } });
  };
  await invalid({ ...ballot, options: [first] });
  await invalid({ ...ballot, options: [] });
  await invalid({ ...ballot, options: [first, second, third, { localStart: "2040-01-18T15:00", utcOffsetMinutes: -300 }] });
  await invalid({ ...ballot, options: [first, first] });
  await invalid({ ...ballot, options: [first, { localStart: "2020-01-15T15:00", utcOffsetMinutes: -300 }] });
  await invalid({ ...ballot, options: [first, { localStart: "2040-03-11T02:30", utcOffsetMinutes: -300 }] });
  await invalid({ ...ballot, options: [first, { localStart: "2040-03-11T02:30", utcOffsetMinutes: -240 }] });
  await invalid({ ...ballot, options: [first, { localStart: "2040-11-04T01:30", utcOffsetMinutes: 0 }] });
  await invalid({ ...ballot, options: [first, { localStart: "2040-02-30T09:00", utcOffsetMinutes: -300 }] }, "options");
  await invalid({ ...ballot, planningZone: "America/Fictitious" }, "options");
  expect((await post({ ...ballot, title: "" })).status).toBe(400);
  expect((await post({ ...ballot, title: "x".repeat(121) })).status).toBe(400);
  expect((await post({ ...ballot, location: "Community room" })).status).toBe(400);
  expect((await post({ ...ballot, meetingUrl: join.meetingUrl })).status).toBe(400);
  expect((await post({ ...ballot, mode: "remote" })).status).toBe(400);
  expect((await app.request(path(), { method: "POST", json: ballot, cookie: organizer })).status).toBe(400);

  const fold = { localStart: "2040-11-04T01:30" };
  const detail = await read(await publish({
    ...ballot, options: [{ ...fold, utcOffsetMinutes: -300 }, { ...fold, utcOffsetMinutes: -240 }],
  }));
  expect(detail.options.map(({ startAt }) => startAt)).toEqual(["2040-11-04T05:30:00.000Z", "2040-11-04T06:30:00.000Z"]);
});

it("replays a lost create response and rejects a changed payload for the same organizer and community", async () => {
  const key = randomUUID();
  const url = await publish(ballot, organizer, path(), key);
  expect(await publish(ballot, organizer, path(), key)).toBe(url);
  const changed = await send("POST", path(), { ...ballot, title: "Changed" }, organizer, key);
  expect(changed.status).toBe(409);
  expect(await json(changed)).toMatchObject({ code: "MEETUP_BALLOT_OPERATION_CONFLICT" });
  expect(await publish(ballot, voter, path(), key)).not.toBe(url);
  expect(await publish(ballot, organizer, path(secondId), key)).not.toBe(url);
  expect(app.db.select().from(meetupBallot).where(eq(meetupBallot.createOperationKey, key)).all()).toHaveLength(3);
  expect((await app.request(path(), { method: "POST", json: ballot, cookie: organizer })).status).toBe(400);
});

it("lets any active member create a ballot and shows each member only their own selections", async () => {
  const url = await publish(ballot, voter);
  const detail = await read(url, voter);
  expect(detail).toMatchObject({ organizerDisplayName: "Ballot voter", canVote: false, canConvert: true });
  expect((await vote(url, pick(detail, 0), 0, organizer)).status).toBe(200);
  expect((await vote(url, pick(detail, 0, 1), 0, voterTwo)).status).toBe(200);
  expect((await vote(url, pick(detail, 1), 0, owner)).status).toBe(200);
  expect(await read(url, organizer)).toMatchObject({ ownResponse: { optionIds: pick(detail, 0), version: 1 }, canVote: true });
  expect(await read(url, voterTwo)).toMatchObject({ ownResponse: { optionIds: pick(detail, 0, 1), version: 1 } });
});

it("shows the organizer per-option totals and no one any identity, while other members get no totals", async () => {
  const url = await publish();
  const detail = await read(url);
  const one = pick(detail, 0);
  expect((await vote(url, pick(detail, 0, 1), 0, voter)).status).toBe(200);
  expect((await vote(url, one, 0, voterTwo)).status).toBe(200);

  const asOrganizer = await app.request(url, { cookie: organizer });
  const organizerBody: unknown = await asOrganizer.json();
  const parsed = meetupBallotDetailSchema.parse(organizerBody);
  expect(parsed.options.map(({ total }) => total)).toEqual([2, 1, 0]);
  expect(parsed.ownResponse).toEqual({ optionIds: [], version: 0 });
  const text = JSON.stringify(organizerBody);
  for (const secret of [ids.voter, ids.voterTwo, accounts.voter, accounts.voterTwo, "Ballot voter", "Second voter", "ballot-voter"]) {
    expect(text).not.toContain(secret);
  }

  for (const cookie of [voter, voterTwo, owner]) {
    const body: unknown = await (await app.request(url, { cookie })).json();
    expect(meetupBallotDetailSchema.parse(body).options.map(({ total }) => total)).toEqual([null, null, null]);
  }
  const ownerView = await read(url, owner);
  expect(ownerView).toMatchObject({ ownResponse: { optionIds: [], version: 0 }, canVote: true, canCancel: true, canConvert: false });
  expect(await read(url, voter)).toMatchObject({ ownResponse: { optionIds: pick(detail, 0, 1), version: 1 } });

  for (const result of [await vote(url, one, 1, voter), await send("POST", url + "/cancel", { expectedVersion: 99 })]) {
    const body: unknown = await result.json();
    for (const secret of [ids.voter, ids.voterTwo, "Second voter"]) expect(JSON.stringify(body)).not.toContain(secret);
  }
  const listed = meetupBallotListSchema.parse(await (await app.request(path(), { cookie: organizer })).json());
  const listText = JSON.stringify(listed.items.find(({ id }) => id === detail.id));
  expect(listText).toContain(detail.id);
  expect(listText).not.toContain("total");
  for (const secret of [ids.voter, ids.voterTwo, "Ballot voter", "Second voter"]) expect(listText).not.toContain(secret);
});

it("saves, revises and clears multiple selections and rejects the organizer, foreign options and stale versions", async () => {
  const url = await publish();
  const detail = await read(url);
  const other = await read(await publish());
  const foreignCommunity = await read(await publish(ballot, organizer, path(secondId)), organizer);
  expect((await vote(url, pick(detail, 0, 2))).status).toBe(200);
  expect(await read(url, voter)).toMatchObject({ ownResponse: { optionIds: pick(detail, 0, 2), version: 1 } });
  expect((await vote(url, pick(detail, 1), 1)).status).toBe(200);
  expect(await read(url, voter)).toMatchObject({ ownResponse: { optionIds: pick(detail, 1), version: 2 } });
  expect((await vote(url, [], 2)).status).toBe(200);
  expect(await read(url, voter)).toMatchObject({ ownResponse: { optionIds: [], version: 3 } });
  expect((await vote(url, optionIds(detail), 3)).status).toBe(200);
  expect(app.db.select().from(meetupBallotSelection).where(eq(meetupBallotSelection.ballotId, detail.id)).all()).toHaveLength(3);

  // Stale versions conflict, and a conflict changes nothing.
  for (const expectedVersion of [0, 3, 9]) {
    const stale = await vote(url, pick(detail, 0), expectedVersion);
    expect(stale.status).toBe(409);
    expect(await json(stale)).toMatchObject({ code: "MEETUP_BALLOT_STALE" });
  }
  expect((await read(url, voter)).ownResponse).toEqual({ optionIds: optionIds(detail), version: 4 });

  // The organizer cannot vote; options must belong to this ballot in this community.
  const organizerVote = await vote(url, pick(detail, 0), 0, organizer);
  expect(organizerVote.status).toBe(409);
  expect(app.db.select().from(meetupBallotResponse).where(eq(meetupBallotResponse.ballotId, detail.id)).all()).toHaveLength(1);
  for (const optionId of [...pick(other, 0), ...pick(foreignCommunity, 0), randomUUID()]) {
    const response = await vote(url, [optionId], 0, voterTwo);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "INVALID_INPUT", fieldErrors: { optionIds: [expect.any(String)] } });
  }
  // Malformed requests.
  const [firstOption] = pick(detail, 0);
  if (!firstOption) throw new Error("Missing option");
  for (const body of [
    { optionIds: [firstOption, firstOption], expectedVersion: 0 }, { optionIds: [...optionIds(detail), randomUUID()], expectedVersion: 0 },
    { optionIds: ["not-a-uuid"], expectedVersion: 0 }, { optionIds: [], expectedVersion: -1 }, { optionIds: [] },
    { optionIds: [], expectedVersion: 0, extra: true },
  ]) expect((await send("PUT", url + "/response", body, voterTwo)).status).toBe(400);
  expect((await read(url, voterTwo)).ownResponse).toEqual({ optionIds: [], version: 0 });
});

it("replays an accepted vote by operation key and rejects the key with a changed payload", async () => {
  const url = await publish();
  const detail = await read(url);
  const key = randomUUID();
  const responses = await Promise.all([
    vote(url, pick(detail, 0), 0, voter, key), vote(url, pick(detail, 0), 0, voter, key),
  ]);
  expect(responses.map(({ status }) => status)).toEqual([200, 200]);
  expect(await read(url, voter)).toMatchObject({ ownResponse: { optionIds: pick(detail, 0), version: 1 } });
  expect((await vote(url, pick(detail, 1), 0, voter, key)).status).toBe(409);
  expect((await vote(url, pick(detail, 1), 1, voter)).status).toBe(200);
  // A lost response retried after a later change does not undo the change.
  expect((await vote(url, pick(detail, 0), 0, voter, key)).status).toBe(200);
  expect(await read(url, voter)).toMatchObject({ ownResponse: { optionIds: pick(detail, 1), version: 2 } });
  expect((await app.request(url + "/response", { method: "PUT", json: { optionIds: [], expectedVersion: 2 }, cookie: voter })).status).toBe(400);
});

it("lets two members vote at the same time without conflicting and serializes one member's competing saves", async () => {
  const url = await publish();
  const detail = await read(url);
  const results = await Promise.all([
    vote(url, pick(detail, 0), 0, voter), vote(url, pick(detail, 0, 2), 0, voterTwo), vote(url, pick(detail, 1), 0, owner),
  ]);
  expect(results.map(({ status }) => status)).toEqual([200, 200, 200]);
  expect((await read(url)).options.map(({ total }) => total)).toEqual([2, 1, 1]);

  const racing = await Promise.all([vote(url, pick(detail, 1), 1, voter), vote(url, pick(detail, 2), 1, voter)]);
  expect(racing.map(({ status }) => status).sort()).toEqual([200, 409]);
});

it("keeps every voted option selectable until its own start time and rejects elapsed options", async () => {
  const url = await publish();
  const detail = await read(url);
  const [early, middle, late] = pick(detail, 0, 1, 2);
  if (!early || !middle || !late) throw new Error("Missing options");
  elapse(early);
  const afterwards = await read(url, voter);
  expect(afterwards).toMatchObject({ state: "open", canVote: true });
  expect(afterwards.options.map(({ votable }) => votable)).toEqual([false, true, true]);
  expect(afterwards.options.map(({ id }) => id)).toContain(early);
  expect((await vote(url, [early, middle])).status).toBe(409);
  expect((await vote(url, [early])).status).toBe(409);
  expect((await read(url, voter)).ownResponse.version).toBe(0);
  expect((await vote(url, [middle, late])).status).toBe(200);
  expect((await read(url, voter)).ownResponse.optionIds.sort()).toEqual([middle, late].sort());
});

it("counts only active memberships with active accounts in the organizer totals", async () => {
  const url = await publish();
  const detail = await read(url);
  expect((await vote(url, pick(detail, 0, 1), 0, voter)).status).toBe(200);
  expect((await vote(url, pick(detail, 0), 0, voterTwo)).status).toBe(200);
  const totals = async () => (await read(url)).options.map(({ total }) => total);
  expect(await totals()).toEqual([2, 1, 0]);
  try {
    for (const status of ["suspended", "revoked"] as const) {
      app.db.update(membership).set({ status }).where(eq(membership.id, ids.voter)).run();
      expect(await totals()).toEqual([1, 0, 0]);
      expect((await app.request(url, { cookie: voter })).status).toBe(404);
      expect((await vote(url, pick(detail, 0), 1, voter)).status).toBe(404);
    }
    app.db.update(membership).set({ status: "active" }).where(eq(membership.id, ids.voter)).run();
    expect(await totals()).toEqual([2, 1, 0]);
    app.db.update(user).set({ status: "suspended" }).where(eq(user.id, accounts.voterTwo)).run();
    expect(await totals()).toEqual([1, 1, 0]);
  } finally {
    app.db.update(membership).set({ status: "active" }).where(eq(membership.id, ids.voter)).run();
    app.db.update(user).set({ status: "active" }).where(eq(user.id, accounts.voterTwo)).run();
  }
  expect(await totals()).toEqual([2, 1, 0]);
});

it("derives expiry when no option remains in the future and keeps the closed ballot readable", async () => {
  const url = await publish();
  const detail = await read(url);
  expect((await vote(url, pick(detail, 0))).status).toBe(200);
  for (const option of detail.options) elapse(option.id);
  const expired = await read(url, voter);
  expect(expired).toMatchObject({ state: "expired", canVote: false, canConvert: false, canCancel: false, meetupId: null });
  expect(expired.options.every(({ votable }) => !votable)).toBe(true);
  expect(await read(url)).toMatchObject({ state: "expired", canConvert: false, canCancel: false });
  expect((await vote(url, [], 1)).status).toBe(409);
  expect((await send("POST", url + "/cancel", { expectedVersion: 1 })).status).toBe(409);
  expect((await send("POST", url + "/convert", { optionId: detail.options[0]?.id, ...join, expectedVersion: 1 })).status).toBe(409);
  const listed = meetupBallotListSchema.parse(await (await app.request(path(), { cookie: voter })).json());
  expect(listed.items.map(({ id }) => id)).not.toContain(detail.id);
  expect(app.db.select({ status: meetupBallot.status }).from(meetupBallot).where(eq(meetupBallot.id, detail.id)).get()).toEqual({ status: "open" });
});

it("lists a bounded set of open ballots with the soonest option first and the viewer's own selections", async () => {
  const scoped = await createCommunity("Listed ballots", "List owner");
  const listMember = randomUUID();
  app.db.insert(membership).values({
    id: listMember, communityId: scoped, accountId: accounts.voter, displayName: "List voter", role: "member", createdAt: new Date(),
  }).run();
  const scopedPath = path(scoped);
  const at = (day: number) => ({ localStart: "2040-02-" + String(day).padStart(2, "0") + "T10:00", utcOffsetMinutes: -300 });
  const urls: string[] = [];
  for (const day of [20, 10, 15]) urls.push(await publish({ ...ballot, title: "Day " + day, options: [at(day + 8), at(day), at(day + 3)] }, owner, scopedPath));
  const [late, soon, mid] = urls;
  if (!late || !soon || !mid) throw new Error("Missing fixtures");
  const soonDetail = await read(soon, owner);
  expect((await vote(soon, pick(soonDetail, 0), 0, voter)).status).toBe(200);
  const cancelled = await publish({ ...ballot, title: "Cancelled" }, owner, scopedPath);
  expect((await send("POST", cancelled + "/cancel", { expectedVersion: 1 }, owner)).status).toBe(200);
  const converted = await publish({ ...ballot, title: "Converted" }, owner, scopedPath);
  const convertedDetail = await read(converted, owner);
  expect((await send("POST", converted + "/convert", { optionId: convertedDetail.options[0]?.id, ...join, expectedVersion: 1 }, owner)).status).toBe(200);
  const expired = await publish({ ...ballot, title: "Expired" }, owner, scopedPath);
  for (const option of (await read(expired, owner)).options) elapse(option.id);

  const response = await app.request(scopedPath, { cookie: voter });
  expect(response.status).toBe(200);
  const list = meetupBallotListSchema.parse(await response.json());
  expect(list.items.map(({ title }) => title)).toEqual(["Day 10", "Day 15", "Day 20"]);
  expect(list.items[0]).toMatchObject({
    state: "open", mode: "hybrid", durationMinutes: 90, planningZone: "America/New_York", organizerDisplayName: "List owner",
  });
  const starts = list.items[0]?.options.map(({ startAt }) => startAt) ?? [];
  expect(starts).toHaveLength(3);
  expect(starts).toEqual([...starts].sort());
  expect(list.items[0]?.ownOptionIds).toEqual(pick(soonDetail, 0));
  expect(list.items[1]?.ownOptionIds).toEqual([]);
  expect(list.items.every(({ canVote }) => canVote)).toBe(true);
  const organizerList = meetupBallotListSchema.parse(await (await app.request(scopedPath, { cookie: owner })).json());
  expect(organizerList.items.some(({ canVote }) => canVote)).toBe(false);
  expect(list.items[0]).not.toHaveProperty("description");

  const many = Array.from({ length: 22 }, (_, index) => index);
  for (const index of many) await publish({ ...ballot, title: "Bulk " + index, options: [at(1 + (index % 9)), at(28)] }, owner, scopedPath);
  const bounded = meetupBallotListSchema.parse(await (await app.request(scopedPath, { cookie: voter })).json());
  expect(bounded.items).toHaveLength(20);
  expect(bounded.items.map(({ options }) => options[0]?.startAt)).toEqual(
    [...bounded.items.map(({ options }) => options[0]?.startAt)].sort(),
  );
});

it("lets the organizer or a community owner cancel an open ballot and no one else", async () => {
  const url = await publish();
  const detail = await read(url);
  expect((await send("POST", url + "/cancel", { expectedVersion: 1 }, voter)).status).toBe(409);
  expect((await send("POST", url + "/cancel", { expectedVersion: 1 }, voterTwo)).status).toBe(409);
  expect((await send("POST", url + "/cancel", {}, owner)).status).toBe(400);
  expect((await send("POST", url + "/cancel", { expectedVersion: 2 }, owner)).status).toBe(409);
  expect((await vote(url, pick(detail, 0), 0, voter)).status).toBe(200);
  const key = randomUUID();
  const cancel = () => send("POST", url + "/cancel", { expectedVersion: 1 }, organizer, key);
  expect((await cancel()).status).toBe(200);
  expect((await cancel()).status).toBe(200);
  expect(await read(url, voter)).toMatchObject({ state: "cancelled", version: 2, canVote: false, canCancel: false, canConvert: false });
  expect((await send("POST", url + "/cancel", { expectedVersion: 1 }, organizer, key)).status).toBe(200);
  expect((await send("POST", url + "/cancel", { expectedVersion: 2 }, organizer)).status).toBe(409);
  expect((await vote(url, pick(detail, 1), 1, voter)).status).toBe(409);
  expect((await send("POST", url + "/convert", { optionId: detail.options[0]?.id, ...join, expectedVersion: 2 })).status).toBe(409);

  const owned = await publish(ballot, voter);
  expect(await read(owned, owner)).toMatchObject({ canCancel: true, canConvert: false });
  expect((await send("POST", owned + "/cancel", { expectedVersion: 1 }, voterTwo)).status).toBe(409);
  const result = await send("POST", owned + "/cancel", { expectedVersion: 1 }, owner);
  expect(result.status).toBe(200);
  expect(meetupBallotWriteResultSchema.parse(await result.json())).toEqual({ id: (await read(owned, owner)).id, meetupId: null });
  expect(await read(owned, voter)).toMatchObject({ state: "cancelled" });
});

it("converts an option into exactly one Proposed Meetup with no inherited replies and closes voting", async () => {
  const titled = { ...ballot, title: "Convert night" };
  const url = await publish(titled);
  const detail = await read(url);
  const [chosen, popular] = pick(detail, 2, 0);
  if (!chosen || !popular) throw new Error("Missing options");
  expect((await vote(url, [popular], 0, voter)).status).toBe(200);
  expect((await vote(url, [popular], 0, voterTwo)).status).toBe(200);

  // Only the organizer converts. Join details follow the normal rules for the ballot mode.
  const body = { optionId: chosen, ...join, expectedVersion: 1 };
  expect((await send("POST", url + "/convert", body, owner)).status).toBe(409);
  expect((await send("POST", url + "/convert", body, voter)).status).toBe(409);
  for (const invalid of [
    { ...body, location: "" }, { ...body, meetingUrl: "javascript:alert(1)" }, { ...body, meetingUrl: "http://meet.example.test/room" },
    { ...body, meetingUrl: "https://account:password@meet.example.test/room" },
  ]) {
    const response = await send("POST", url + "/convert", invalid);
    expect(response.status).toBe(400);
    const error = await json(response);
    expect(error).toMatchObject({ code: "INVALID_INPUT" });
    expect(error).toHaveProperty("fieldErrors");
  }
  expect((await send("POST", url + "/convert", { ...body, meetingUrl: "javascript:alert(1)" })).status).toBe(400);
  expect(await read(url)).toMatchObject({ state: "open", version: 1, meetupId: null });
  expect(app.db.select().from(meetup).where(eq(meetup.title, titled.title)).all()).toHaveLength(0);
  expect((await send("POST", url + "/convert", { ...body, optionId: randomUUID() })).status).toBe(400);
  expect((await send("POST", url + "/convert", { ...body, expectedVersion: 7 })).status).toBe(409);

  const key = randomUUID();
  const convert = () => send("POST", url + "/convert", body, organizer, key);
  const converted = await convert();
  expect(converted.status).toBe(200);
  const result = meetupBallotWriteResultSchema.parse(await converted.json());
  expect(result.id).toBe(detail.id);
  if (!result.meetupId) throw new Error("Expected a Meetup");

  const created = meetupDetailSchema.parse(await (await app.request(meetupPath() + "/" + result.meetupId, { cookie: voter })).json());
  expect(created).toMatchObject({
    title: titled.title, description: titled.description, planningZone: ballot.planningZone, durationMinutes: 90, mode: "hybrid",
    startAt: "2040-01-17T20:00:00.000Z", location: join.location, meetingUrl: join.meetingUrl, status: "proposed",
    version: 1, proposalRevision: 1, organizerDisplayName: "Ballot organizer",
    counts: { yes: 0, maybe: 0, no: 0 }, attendees: [], ownRsvp: { answer: null, version: 0 }, canRsvp: true,
  });
  expect(app.db.select().from(meetupRsvp).where(eq(meetupRsvp.meetupId, result.meetupId)).all()).toEqual([]);
  expect(await read(url, voter)).toMatchObject({
    state: "converted", meetupId: result.meetupId, version: 2, canVote: false, canConvert: false, canCancel: false,
  });
  expect((await read(url, organizer)).options.map(({ total, votable }) => ({ total, votable }))).toEqual([
    { total: 2, votable: false }, { total: 0, votable: false }, { total: 0, votable: false },
  ]);
  const hiddenFromList = meetupBallotListSchema.parse(await (await app.request(path(), { cookie: voter })).json());
  expect(hiddenFromList.items.map(({ id }) => id)).not.toContain(detail.id);

  // A lost response retried with the same key returns the same Meetup and does not create another.
  const replay = meetupBallotWriteResultSchema.parse(await (await convert()).json());
  expect(replay).toEqual(result);
  expect(app.db.select().from(meetup).where(eq(meetup.title, titled.title)).all()).toHaveLength(1);
  expect(app.db.select().from(meetup).where(eq(meetup.id, result.meetupId)).get()?.organizerId).toBe(ids.organizer);

  // Voting, cancelling and converting again are closed.
  expect((await vote(url, [popular], 1, voter)).status).toBe(409);
  expect((await send("POST", url + "/cancel", { expectedVersion: 2 })).status).toBe(409);
  expect((await send("POST", url + "/convert", { ...body, expectedVersion: 2 })).status).toBe(409);
  expect((await send("POST", url + "/convert", { ...body, expectedVersion: 2 }, organizer, randomUUID())).status).toBe(409);
  expect((await send("POST", url + "/convert", { ...body, location: "Elsewhere" }, organizer, key)).status).toBe(409);
  expect(app.db.select().from(meetup).where(eq(meetup.title, titled.title)).all()).toHaveLength(1);

  // The normal Meetup lifecycle takes over: fresh replies and the existing confirm action.
  const meetupUrl = meetupPath() + "/" + result.meetupId;
  const rsvp = { proposalRevision: 1, expectedRsvpVersion: 0, answer: "yes", participationMode: "online", shareAttendance: false };
  expect((await send("PUT", meetupUrl + "/rsvp", rsvp, voter)).status).toBe(200);
  expect((await send("POST", meetupUrl + "/confirm", { expectedVersion: 1 }, organizer)).status).toBe(200);
});

it("converts a zero-vote option and enforces the mode's join details", async () => {
  const online = await publish({ ...ballot, mode: "online" });
  const onlineDetail = await read(online);
  expect((await vote(online, pick(onlineDetail, 0), 0, voter)).status).toBe(200);
  const target = onlineDetail.options[1]?.id;
  expect((await send("POST", online + "/convert", { optionId: target, ...join, expectedVersion: 1 })).status).toBe(400);
  expect((await send("POST", online + "/convert", { optionId: target, meetingUrl: "", expectedVersion: 1 })).status).toBe(400);
  const response = await send("POST", online + "/convert", { optionId: target, meetingUrl: join.meetingUrl, expectedVersion: 1 });
  expect(response.status).toBe(200);
  const { meetupId } = meetupBallotWriteResultSchema.parse(await response.json());
  expect(await (await app.request(meetupPath() + "/" + meetupId, { cookie: voter })).json()).toMatchObject({
    mode: "online", location: "", meetingUrl: join.meetingUrl, startAt: "2040-01-16T20:00:00.000Z", counts: { yes: 0 },
  });

  const inPerson = await publish({ ...ballot, mode: "in-person" });
  const inPersonDetail = await read(inPerson);
  const body = { optionId: inPersonDetail.options[0]?.id, location: "Community room", expectedVersion: 1 };
  expect((await send("POST", inPerson + "/convert", { ...body, meetingUrl: join.meetingUrl })).status).toBe(400);
  expect((await send("POST", inPerson + "/convert", { ...body, location: "" })).status).toBe(400);
  expect((await send("POST", inPerson + "/convert", body)).status).toBe(200);
  expect(await read(inPerson, voter)).toMatchObject({ state: "converted" });
});

it("rejects converting an option that has started", async () => {
  const url = await publish();
  const detail = await read(url);
  const [early, late] = pick(detail, 0, 2);
  if (!early) throw new Error("Missing option");
  elapse(early);
  const response = await send("POST", url + "/convert", { optionId: early, ...join, expectedVersion: 1 });
  expect(response.status).toBe(409);
  expect(await read(url)).toMatchObject({ state: "open", meetupId: null });
  expect((await send("POST", url + "/convert", { optionId: late, ...join, expectedVersion: 1 })).status).toBe(200);
});

it("lets exactly one of competing cancel and convert requests win, and one of two conversions", async () => {
  const raceUrl = await publish({ ...ballot, title: "Race night" });
  const [raceOption] = pick(await read(raceUrl), 1);
  if (!raceOption) throw new Error("Missing option");
  const [cancelled, converted, voted] = await Promise.all([
    send("POST", raceUrl + "/cancel", { expectedVersion: 1 }),
    send("POST", raceUrl + "/convert", { optionId: raceOption, ...join, expectedVersion: 1 }),
    vote(raceUrl, [raceOption], 0, voter),
  ]);
  const meetups = app.db.select().from(meetup).where(eq(meetup.title, "Race night")).all();
  const final = await read(raceUrl);
  expect([cancelled.status, converted.status].sort()).toEqual([200, 409]);
  expect([200, 409]).toContain(voted.status);
  if (cancelled.status === 200) {
    expect(final).toMatchObject({ state: "cancelled", meetupId: null });
    expect(meetups).toEqual([]);
  } else {
    expect(final).toMatchObject({ state: "converted" });
    expect(meetups.map(({ id }) => id)).toEqual([final.meetupId]);
  }
  expect(final.version).toBe(2);

  const doubleUrl = await publish({ ...ballot, title: "Double night" });
  const [doubleOption] = pick(await read(doubleUrl), 0);
  const both = await Promise.all([
    send("POST", doubleUrl + "/convert", { optionId: doubleOption, ...join, expectedVersion: 1 }),
    send("POST", doubleUrl + "/convert", { optionId: doubleOption, ...join, expectedVersion: 1 }),
  ]);
  expect(both.map(({ status }) => status).sort()).toEqual([200, 409]);
  expect(app.db.select().from(meetup).where(eq(meetup.title, "Double night")).all()).toHaveLength(1);
});

it("treats another community's ballot exactly like a missing one and denies non-members", async () => {
  const url = await publish();
  const detail = await read(url);
  const id = detail.id;
  const missing = randomUUID();
  const body = { optionId: detail.options[0]?.id, ...join, expectedVersion: 1 };
  const requests = (base: string, ballotId: string, cookie: string) => [
    app.request(base + "/" + ballotId, { cookie }),
    send("PUT", base + "/" + ballotId + "/response", { optionIds: pick(detail, 0), expectedVersion: 0 }, cookie),
    send("POST", base + "/" + ballotId + "/cancel", { expectedVersion: 1 }, cookie),
    send("POST", base + "/" + ballotId + "/convert", body, cookie),
  ];
  // Owner of the other community, and a member of both communities, see the same response as for a missing id.
  for (const cookie of [owner, voter, organizer]) {
    const foreign = await Promise.all(requests(path(secondId), id, cookie));
    const absent = await Promise.all(requests(path(secondId), missing, cookie));
    expect(foreign.map(({ status }) => status)).toEqual([404, 404, 404, 404]);
    const foreignBodies = await Promise.all(foreign.map(json));
    expect(foreignBodies).toEqual(await Promise.all(absent.map(json)));
    expect(foreignBodies[0]).toMatchObject({ code: "MEETUP_BALLOT_NOT_FOUND" });
  }
  const sameCommunity = await Promise.all(requests(path(), missing, organizer));
  expect(sameCommunity.map(({ status }) => status)).toEqual([404, 404, 404, 404]);
  expect(await json(sameCommunity[0] ?? new Response())).toMatchObject({ code: "MEETUP_BALLOT_NOT_FOUND" });
  expect(await read(url)).toMatchObject({ state: "open", version: 1, ownResponse: { optionIds: [], version: 0 } });
  expect(app.db.select().from(meetup).where(eq(meetup.title, ballot.title)).all().filter(({ communityId: scope }) => scope === secondId)).toEqual([]);

  const other = await publish(ballot, organizer, path(secondId));
  const otherDetail = await read(other);
  const secondList = meetupBallotListSchema.parse(await (await app.request(path(secondId), { cookie: owner })).json());
  expect(secondList.items.map(({ id: listed }) => listed)).toContain(otherDetail.id);
  expect(secondList.items.map(({ id: listed }) => listed)).not.toContain(id);
  expect((await vote(url, pick(otherDetail, 0), 0, voterTwo)).status).toBe(400);

  // People outside the community and signed-out requests are denied.
  for (const target of [path(), url]) {
    expect((await app.request(target, { cookie: outsider })).status).toBe(404);
    expect((await app.request(target)).status).toBe(401);
  }
  expect((await send("POST", path(), ballot, outsider)).status).toBe(404);
  expect((await vote(url, pick(detail, 0), 0, outsider)).status).toBe(404);
  expect((await send("POST", url + "/cancel", { expectedVersion: 1 }, outsider)).status).toBe(404);
  expect((await send("POST", url + "/convert", body, outsider)).status).toBe(404);
  for (const [method, target, json] of [
    ["POST", path(), ballot], ["PUT", url + "/response", { optionIds: [], expectedVersion: 0 }],
    ["POST", url + "/cancel", { expectedVersion: 1 }], ["POST", url + "/convert", body],
  ] as const) {
    expect((await app.request(target, { method, json, headers: { "idempotency-key": randomUUID() } })).status).toBe(401);
  }
});

it("enforces community scope and one response per member in the database", async () => {
  const detail = await read(await publish());
  const foreign = await read(await publish(ballot, organizer, path(secondId)));
  const [localOption] = pick(detail, 0);
  const [foreignOption] = pick(foreign, 0);
  if (!localOption || !foreignOption) throw new Error("Missing options");
  const response = { communityId, ballotId: detail.id, memberId: ids.voter, version: 1 };
  expect(() => app.db.insert(meetupBallotResponse).values({ ...response, memberId: ids.secondVoter }).run()).toThrow(/FOREIGN KEY/);
  expect(() => app.db.insert(meetupBallotResponse).values({ ...response, communityId: secondId }).run()).toThrow(/FOREIGN KEY/);
  app.db.insert(meetupBallotResponse).values(response).run();
  expect(() => app.db.insert(meetupBallotResponse).values(response).run()).toThrow(/UNIQUE|PRIMARY/);
  const selection = { communityId, ballotId: detail.id, memberId: ids.voter, optionId: localOption };
  expect(() => app.db.insert(meetupBallotSelection).values({ ...selection, optionId: foreignOption }).run()).toThrow(/FOREIGN KEY/);
  expect(() => app.db.insert(meetupBallotSelection).values({ ...selection, memberId: ids.voterTwo }).run()).toThrow(/FOREIGN KEY/);
  app.db.insert(meetupBallotSelection).values(selection).run();
  expect(() => app.db.insert(meetupBallotSelection).values(selection).run()).toThrow(/UNIQUE|PRIMARY/);
  const row = app.db.select().from(meetupBallot).where(eq(meetupBallot.id, detail.id)).get();
  if (!row) throw new Error("Missing ballot");
  expect(() => app.db.insert(meetupBallot).values({ ...row, id: randomUUID(), organizerId: ids.secondOrganizer }).run()).toThrow(/FOREIGN KEY/);
  expect(() => app.db.insert(meetupBallotOption).values({ id: randomUUID(), communityId: secondId, ballotId: detail.id, startAt: new Date() }).run())
    .toThrow(/FOREIGN KEY/);
  expect(() => app.db.insert(meetupBallotOption).values({
    id: randomUUID(), communityId, ballotId: detail.id, startAt: new Date("2040-01-15T20:00:00.000Z"),
  }).run()).toThrow(/UNIQUE/);
  const createMeetup = async (scope: string) => {
    const response = await send("POST", meetupPath(scope), {
      title: "Linked", description: "", localStart: "2040-01-15T15:00", planningZone: "America/New_York", utcOffsetMinutes: -300,
      durationMinutes: 60, mode: "in-person", location: "Room",
    });
    expect(response.status).toBe(201);
    return meetupWriteResultSchema.parse(await response.json()).id;
  };
  const [local, remote] = [await createMeetup(communityId), await createMeetup(secondId)];
  const convertedRow = (meetupId: string | null) => ({ status: "converted" as const, meetupId });
  const link = (ballotId: string, meetupId: string | null) =>
    app.db.update(meetupBallot).set(convertedRow(meetupId)).where(eq(meetupBallot.id, ballotId)).run();
  expect(() => link(detail.id, remote)).toThrow(/FOREIGN KEY/);
  expect(() => link(detail.id, null)).toThrow(/CHECK/);
  link(detail.id, local);
  const another = await read(await publish());
  expect(() => link(another.id, local)).toThrow(/UNIQUE/);
});
