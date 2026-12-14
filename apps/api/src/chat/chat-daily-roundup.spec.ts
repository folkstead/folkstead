import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { chatPageSchema } from "#contracts/chat";
import { meetupWriteResultSchema } from "#contracts/meetup";
import { quickInviteSchema } from "#contracts/quick-invite";
import { community, membership } from "#platform/api/schema";
import { addMember, blockBetween, createCommunity, createPerson } from "../testing/community-world.js";
import type { Person } from "../testing/community-world.js";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";

let app: TestApp;
let owner: Person;
let member: Person;
let ownerId: string;
let memberId: string;
let communityId: string;
let settingsId: string;
let otherId: string;
let dstId: string;
const base = (id: string) => "/api/communities/" + id;
const settings = (id: string) => base(id) + "/chat/daily-roundup/settings";
const feed = (id: string) => base(id) + "/chat/community/messages";

beforeAll(async () => {
  app = await openTestApp();
  owner = await createPerson(app, "roundup-owner@example.test");
  member = await createPerson(app, "roundup-reader@example.test");
  communityId = await createCommunity(app, owner, "Roundup");
  settingsId = await createCommunity(app, owner, "Roundup Settings");
  otherId = await createCommunity(app, member, "Other Roundup");
  dstId = await createCommunity(app, owner, "Local Roundup");
  const membershipRow = app.db.select().from(membership)
    .where(and(eq(membership.communityId, communityId), eq(membership.accountId, owner.accountId))).get();
  if (!membershipRow) throw new Error("Missing owner fixture");
  ownerId = membershipRow.id;
  memberId = addMember(app, communityId, member, "Roundup reader");
});

afterAll(async () => { await app?.close(); });

async function page(id: string, person: Person = owner) {
  const response = await app.request(feed(id), { cookie: person.cookie });
  expect(response.status).toBe(200);
  return chatPageSchema.parse(await response.json());
}

async function enable(id: string) {
  const response = await app.request(base(id) + "/features/daily-roundup", {
    method: "PATCH", cookie: owner.cookie, json: { mode: "on", expectedMode: "off" },
  });
  expect(response.status).toBe(200);
}

it("is off by default and restricts scheduling to the owner of this community", async () => {
  app.publishDueScheduledPosts(new Date("2026-03-09T12:00:00Z"));
  expect((await page(settingsId)).items).toEqual([]);
  const config = { hour: 9, expectedRevision: 0 };
  const save = (id: string, person: Person, json = config) => app.request(settings(id), { method: "PUT", cookie: person.cookie, json });
  const original = await app.request(settings(settingsId), { cookie: owner.cookie });
  expect(original.status).toBe(200);
  expect(await original.json()).toEqual({ hour: 8, revision: 0 });
  addMember(app, settingsId, member, "Roundup settings reader");
  expect((await save(settingsId, member)).status).toBe(404);
  expect((await save(otherId, owner)).status).toBe(404);
  expect((await save(settingsId, owner, { ...config, hour: 24 })).status).toBe(400);
  expect((await save(settingsId, owner)).status).toBe(200);
  expect((await save(settingsId, owner, { ...config, hour: 10 })).status).toBe(409);
});

it("updates today's agenda through the normal Meetup and idea routes and freezes it at local midnight", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-03-09T07:59:59Z") });
  try {
    await enable(communityId);
    app.publishDueScheduledPosts();
    expect((await page(communityId)).items).toEqual([]);
    vi.setSystemTime(new Date("2026-03-09T08:00:00Z"));
    app.publishDueScheduledPosts();
    app.publishDueScheduledPosts();
    const empty = (await page(communityId, member)).items;
    expect(empty).toHaveLength(1);
    expect(empty[0]).toMatchObject({ author: null, body: null, notice: { kind: "daily-roundup", date: "2026-03-09", meetups: [], idea: null } });
    const messageId = empty[0]?.id;

    const meetups = base(communityId) + "/meetups";
    const proposal = {
      title: "Seed swap", description: "", localStart: "2026-03-09T16:00", planningZone: "UTC",
      utcOffsetMinutes: 0, durationMinutes: 60, mode: "in-person", location: "Greenhouse", meetingUrl: "",
    };
    const created = await app.request(meetups, { cookie: owner.cookie, headers: { "idempotency-key": randomUUID() }, json: proposal });
    expect(created.status).toBe(201);
    const meetup = meetupWriteResultSchema.parse(await created.json());
    const ideas = base(communityId) + "/activity-ideas";
    const idea = await app.request(ideas, {
      cookie: owner.cookie, headers: { "idempotency-key": randomUUID() }, json: { title: "Garden workshop", description: "Share planting tips." },
    });
    expect(idea.status).toBe(201);
    const ideaBody = meetupWriteResultSchema.parse(await idea.json());
    const current = await page(communityId, member);
    expect(current.unreadCount).toBe(0);
    expect(current.items[0]).toMatchObject({ id: messageId, notice: {
      meetups: [{ id: meetup.id, title: "Seed swap", location: "Greenhouse", status: "proposed", startAt: "2026-03-09T16:00:00.000Z" }],
      idea: { id: ideaBody.id, title: "Garden workshop" },
    } });
    expect((await page(otherId, member)).items).toEqual([]);
    expect((await app.request(feed(otherId), { cookie: owner.cookie })).status).toBe(404);
    expect((await app.request(feed(communityId) + "/" + messageId, {
      method: "DELETE", cookie: owner.cookie, json: { expectedVersion: 1, operationKey: randomUUID() },
    })).status).toBe(404);

    const meetupPath = meetups + "/" + meetup.id;
    const headers = () => ({ "idempotency-key": randomUUID() });
    const edited = await app.request(meetupPath, { method: "PATCH", headers: headers(), cookie: owner.cookie,
      json: { ...proposal, localStart: "2026-03-09T17:00", location: "Picnic tables", expectedVersion: 1 } });
    expect(edited.status).toBe(200);
    const confirmed = await app.request(meetupPath + "/confirm", { headers: headers(), cookie: owner.cookie, json: { expectedVersion: 2 } });
    expect(confirmed.status).toBe(200);
    const final = (await page(communityId, member)).items[0]?.notice;
    expect(final).toMatchObject({ meetups: [{
      id: meetup.id, location: "Picnic tables", status: "confirmed", startAt: "2026-03-09T17:00:00.000Z",
    }] });

    vi.setSystemTime(new Date("2026-03-10T00:01:00Z"));
    // Closing the idea through its usual endpoint after midnight must leave the archived card as it was.
    const closed = await app.request(ideas + "/" + ideaBody.id + "/close", {
      method: "POST", cookie: owner.cookie, json: { expectedVersion: 1 },
    });
    expect(closed.status).toBe(200);
    expect((await page(communityId, member)).items[0]?.notice).toEqual(final);
    blockBetween(app, communityId, ownerId, memberId, memberId);
    expect((await page(communityId, member)).items[0]?.notice).toMatchObject({ idea: null });
    expect((await page(communityId)).items[0]?.notice).toEqual(final);
  } finally {
    vi.useRealTimers();
  }
});

it("keeps Quick Invites within the local day, follows source changes, and redacts ended and blocked invites", async () => {
  const id = await createCommunity(app, owner, "Invite Roundup");
  const reader = addMember(app, id, member, "Invite reader");
  const host = app.db.select({ id: membership.id }).from(membership).where(and(eq(membership.communityId, id), eq(membership.role, "owner"))).get();
  if (!host) throw new Error("Missing invite organizer");
  app.db.update(community).set({ timeZone: "America/Los_Angeles" }).where(eq(community.id, id)).run();
  const path = (community: string) => base(community) + "/meetups/quick-invites";
  const write = (path: string, json: object, method: "POST" | "PATCH" = "POST", person = owner) =>
    app.request(path, { cookie: person.cookie, headers: { "idempotency-key": randomUUID() }, json, method });
  const read = async (person = owner) => (await page(id, person)).items.find(({ notice }) =>
    notice?.kind === "daily-roundup" && notice.date === "2026-03-09");
  const form = { title: "Garden pop-in", startAt: "2026-03-10T00:30:00.000Z", mode: "in-person", place: "Greenhouse", address: "12 Garden Lane" };
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-03-09T23:30:00Z") });
  try {
    const seeded = await write(path(id), form);
    expect(seeded.status).toBe(201);
    const seed = quickInviteSchema.parse(await seeded.json());
    expect((await write(path(id), { ...form, title: "Next day", startAt: "2026-03-10T07:01:00.000Z" })).status).toBe(201);
    expect((await write(path(otherId), { ...form, title: "Other community" }, "POST", member)).status).toBe(201);
    const unread = (await page(id, member)).unreadCount;
    await enable(id);
    app.publishDueScheduledPosts();
    expect((await page(id, member)).unreadCount).toBe(unread);
    expect((await read(member))?.notice).toMatchObject({ quickInvites: [
      { id: seed.id, title: form.title, startAt: form.startAt, place: form.place, address: form.address },
    ] });

    const changed = await write(path(id) + "/" + seed.id, { ...form, place: "Patio", expectedVersion: 1 }, "PATCH");
    expect(changed.status).toBe(200);
    expect((await read(member))?.notice).toMatchObject({ quickInvites: [{ id: seed.id, place: "Patio" }] });
    const added = await write(path(id), { ...form, title: "Soon cancelled" });
    expect(added.status).toBe(201);
    const addedId = quickInviteSchema.parse(await added.json()).id;
    const withAdded = (await read(member))?.notice;
    expect(withAdded?.kind === "daily-roundup" && withAdded.quickInvites.some(({ id }) => id === addedId)).toBe(true);
    expect((await write(path(id) + "/" + addedId + "/cancel", { expectedVersion: 1 })).status).toBe(200);
    expect((await read(member))?.notice).toMatchObject({ quickInvites: [{ id: seed.id }] });
    expect((await page(id, member)).items.some(({ quickInvite }) => quickInvite?.status === "active" && quickInvite.id === seed.id)).toBe(true);

    vi.setSystemTime(new Date("2026-03-10T00:30:00Z"));
    const ended = await read(member);
    expect(ended?.notice).toMatchObject({ quickInvites: [{ id: seed.id, title: form.title, place: null, address: null }] });
    vi.setSystemTime(new Date("2026-03-10T07:00:00Z"));
    app.publishDueScheduledPosts();
    expect((await read(member))?.notice).toEqual(ended?.notice);
    blockBetween(app, id, host.id, reader, reader);
    expect((await read(member))?.notice).toMatchObject({ quickInvites: [] });
    expect((await app.request(path(id) + "/" + seed.id, { cookie: member.cookie })).status).toBe(404);
    expect((await read())?.notice).toEqual(ended?.notice);
  } finally {
    vi.useRealTimers();
  }
});

it("uses the first real instant after a skipped hour and posts once on the repeated hour", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-03-08T09:59:59Z") });
  try {
    app.db.update(community).set({ timeZone: "America/Los_Angeles" }).where(eq(community.id, dstId)).run();
    expect((await app.request(settings(dstId), { method: "PUT", cookie: owner.cookie, json: { hour: 2, expectedRevision: 0 } })).status).toBe(200);
    await enable(dstId);
    app.publishDueScheduledPosts();
    expect((await page(dstId)).items).toEqual([]);
    vi.setSystemTime(new Date("2026-03-08T10:00:00Z"));
    app.publishDueScheduledPosts();
    expect((await page(dstId)).items[0]?.notice).toMatchObject({ date: "2026-03-08", endsAt: "2026-03-09T07:00:00.000Z" });
    vi.setSystemTime(new Date("2026-11-01T07:59:59Z"));
    expect((await app.request(settings(dstId), { method: "PUT", cookie: owner.cookie, json: { hour: 1, expectedRevision: 1 } })).status).toBe(200);
    app.publishDueScheduledPosts();
    expect((await page(dstId)).items).toHaveLength(1);
    for (const at of ["2026-11-01T08:00:00Z", "2026-11-01T09:00:00Z", "2026-11-01T09:30:00Z"]) {
      vi.setSystemTime(new Date(at));
      app.publishDueScheduledPosts();
    }
    const history = (await page(dstId)).items;
    expect(history).toHaveLength(2);
    expect(history[1]).toMatchObject({ createdAt: "2026-11-01T08:00:00.000Z", notice: { date: "2026-11-01" } });
  } finally {
    vi.useRealTimers();
  }
});
