import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { communitiesDashboardSchema, communitiesOverviewSchema, communityUnreadTotalsSchema, dashboardMeetupLimit } from "#communities/contracts";
import { directMessageBlocks } from "#direct-messages/api";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { meetup, meetupRsvp, meetupSeries } from "../db/schema.js";
import { membership, user } from "#platform/api/schema";
import { openTestApp } from "../testing/test-app.js";

const path = "/api/me/communities/overview";
const base = Date.parse("2040-01-15T10:00:00Z");
const at = (offset: number) => new Date(base + offset * 60_000);
type Person = "owner" | "viewer" | "organizer" | "other";
const people: readonly Person[] = ["owner", "viewer", "organizer", "other"];
const email = (person: Person) => `overview-${person}@example.test`;

let app: Awaited<ReturnType<typeof openTestApp>>;
const cookies = new Map<Person, string>();
const accounts = new Map<Person, string>();
const cookie = (person: Person) => cookies.get(person) ?? "";

beforeAll(async () => {
  app = await openTestApp();
  for (const person of people) {
    await app.register(email(person));
    cookies.set(person, await app.signIn(email(person)));
    accounts.set(person, app.db.select({ id: user.id }).from(user).where(eq(user.email, email(person))).get()?.id ?? "");
  }
});
afterAll(async () => { await app?.close(); });

async function createCommunity(name: string, members: readonly Person[], owner: Person = "owner") {
  const response = await app.request("/api/communities", {
    cookie: cookie(owner), headers: { "idempotency-key": randomUUID() },
    json: { name, purpose: "Make plans", guidelines: "Be kind", displayName: "Owner", theme: "grove" },
  });
  expect(response.status).toBe(201);
  const { id } = communitySchema.parse(await response.json());
  const ids = new Map<Person, string>([[owner, app.db.select({ id: membership.id }).from(membership).where(eq(membership.communityId, id)).get()?.id ?? ""]]);
  for (const person of members) {
    ids.set(person, randomUUID());
    app.db.insert(membership).values({ id: ids.get(person) ?? "", communityId: id, accountId: accounts.get(person) ?? "", displayName: person, role: "member", createdAt: new Date() }).run();
  }
  return { id, name, member: (person: Person) => ids.get(person) ?? "" };
}
type Group = Awaited<ReturnType<typeof createCommunity>>;

function plan(group: Group, by: Person, status: "proposed" | "confirmed" | "cancelled", offset: number, series?: { id: string; ordinal: number }) {
  const id = randomUUID();
  app.db.insert(meetup).values({
    id, organizerId: group.member(by), title: "Private title", status, communityId: group.id,
    createOperationKey: randomUUID(), createFingerprint: randomUUID(), description: "Private description",
    startAt: at(offset), planningZone: "UTC", durationMinutes: 60, mode: "in-person", location: "Private address", meetingUrl: "",
    createdAt: new Date(), updatedAt: new Date(), ...(series && { seriesId: series.id, seriesOrdinal: series.ordinal }),
  }).run();
  return id;
}

function answer(group: Group, person: Person, meetupId: string) {
  app.db.insert(meetupRsvp).values({ communityId: group.id, meetupId, memberId: group.member(person), proposalRevision: 1, answer: "no", version: 1 }).run();
}

async function post(group: Group, feed: "announcements" | "community") {
  expect((await app.request(`/api/communities/${group.id}/chat/${feed}/messages`, {
    cookie: cookie("owner"), headers: { "idempotency-key": randomUUID() }, json: { body: "Private feed text" },
  })).status).toBe(201);
}

async function turnOff(group: Group, feature: string) {
  expect((await app.request(`/api/communities/${group.id}/features/${feature}`, {
    method: "PATCH", cookie: cookie("owner"), json: { mode: "off", expectedMode: "on" },
  })).status).toBe(200);
}

const setStatus = (group: Group, person: Person, status: "active" | "suspended" | "revoked") =>
  app.db.update(membership).set({ status }).where(eq(membership.id, group.member(person))).run();

async function overview(person: Person = "viewer") {
  const response = await app.request(path, { cookie: cookie(person) });
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toMatch(/\bno-store\b/);
  const raw = await response.text();
  expect(raw).not.toContain("Private");
  const rows = communitiesOverviewSchema.parse(JSON.parse(raw));
  return { raw, rows, of: (group: Group) => rows.find(({ communityId }) => communityId === group.id) };
}
const row = (group: Group, unread: number, needsReply: number, next: number | null) =>
  ({ communityId: group.id, unread, needsReply, nextStartAt: next === null ? null : at(next).toISOString() });
const sum = (rows: readonly { needsReply: number }[]) => rows.reduce((total, { needsReply }) => total + needsReply, 0);

it("gives each active membership its own unread count, replies needed and next confirmed start, and nothing of anyone else's", async () => {
  const busy = await createCommunity("A busy", ["viewer"]);
  const quiet = await createCommunity("B quiet", ["viewer"]);
  const foreign = await createCommunity("C foreign", []);
  const others = await createCommunity("D others", ["viewer"], "other");
  for (const group of [busy, foreign]) {
    await post(group, "announcements");
    await post(group, "community");
    plan(group, "owner", "confirmed", 30);
    plan(group, "owner", "confirmed", 20);
    plan(group, "owner", "cancelled", 5);
    plan(group, "owner", "proposed", 10);
    plan(group, "owner", "proposed", 11);
  }
  answer(busy, "viewer", plan(busy, "owner", "proposed", 12));
  plan(busy, "viewer", "proposed", 13);
  plan(others, "other", "confirmed", 40);

  const mine = await overview();
  expect(mine.rows).toEqual([row(busy, 2, 2, 20), row(quiet, 0, 0, null), row(others, 0, 0, 40)]);
  expect(mine.raw).not.toContain(foreign.id);

  // The same communities look different to each account: the owner wrote the messages and the proposals.
  const theirs = await overview("owner");
  expect(theirs.rows).toEqual([row(busy, 0, 1, 20), row(quiet, 0, 0, null), row(foreign, 0, 0, 20)]);
  expect(theirs.raw).not.toContain(others.id);
  expect((await overview("organizer")).rows).toEqual([]);
  expect((await app.request(path)).status).toBe(401);

  // Nor does a membership that has ended, or is suspended, show anywhere.
  for (const status of ["suspended", "revoked"] as const) {
    setStatus(busy, "viewer", status);
    const after = await overview();
    expect(after.rows, status).toEqual([row(quiet, 0, 0, null), row(others, 0, 0, 40)]);
    expect(after.raw, status).not.toContain(busy.id);
    setStatus(busy, "viewer", "active");
  }
  expect((await overview()).rows).toEqual(mine.rows);
  for (const group of [busy, quiet, others]) setStatus(group, "viewer", "revoked");
  expect((await overview()).rows).toEqual([]);
});

it("takes nothing from a feature that is off", async () => {
  const group = await createCommunity("Switches", ["viewer"]);
  await post(group, "announcements");
  await post(group, "community");
  plan(group, "owner", "confirmed", 1);
  plan(group, "owner", "proposed", 2);
  expect((await overview()).of(group)).toEqual(row(group, 2, 1, 1));
  await turnOff(group, "announcements");
  expect((await overview()).of(group)).toEqual(row(group, 1, 1, 1));
  await turnOff(group, "meetups");
  expect((await overview()).of(group)).toEqual(row(group, 1, 0, null));
  await turnOff(group, "chat");
  expect((await overview()).of(group)).toEqual(row(group, 0, 0, null));
  setStatus(group, "viewer", "revoked");
});

it("leaves out organizers on either side of a block, in that community only", async () => {
  const north = await createCommunity("North", ["viewer", "organizer"]);
  const east = await createCommunity("East", ["viewer", "organizer"]);
  for (const group of [north, east]) {
    plan(group, "organizer", "confirmed", 1);
    plan(group, "organizer", "proposed", 2);
    plan(group, "owner", "confirmed", 3);
    plan(group, "owner", "proposed", 4);
  }
  const block = (blocker: "viewer" | "organizer", blocked: boolean) => app.db.transaction((tx) => directMessageBlocks.setBlocked?.(tx, {
    communityId: north.id, blockerId: north.member(blocker), blockedId: north.member(blocker === "viewer" ? "organizer" : "viewer"), blocked,
  }));
  const open = await overview();
  expect([open.of(north), open.of(east)]).toEqual([row(north, 0, 2, 1), row(east, 0, 2, 1)]);
  for (const blocker of ["viewer", "organizer"] as const) {
    block(blocker, true);
    const blocked = await overview();
    expect([blocked.of(north), blocked.of(east)], blocker).toEqual([row(north, 0, 1, 3), row(east, 0, 2, 1)]);
    expect((await overview("owner")).of(north), blocker).toEqual(row(north, 0, 1, 1));
    block(blocker, false);
  }
  expect((await overview()).raw).toBe(open.raw);
  for (const group of [north, east]) setStatus(group, "viewer", "revoked");
});

it("counts a series once, by its next date, even for the organizer", async () => {
  const group = await createCommunity("Series", ["viewer"]);
  const series = (status: "proposed" | "confirmed", from: number) => {
    const id = randomUUID();
    app.db.insert(meetupSeries).values({ id, communityId: group.id, organizerId: group.member("viewer"), planningZone: "UTC", nextOrdinal: 3 }).run();
    return [0, 1, 2].map((ordinal) => plan(group, "viewer", status, from + ordinal * 1440, { id, ordinal }));
  };
  series("confirmed", 50);
  const [first = ""] = series("proposed", 60);
  expect((await overview()).of(group)).toEqual(row(group, 0, 1, 50));
  // Answering the next date answers for the series until that date has passed.
  answer(group, "viewer", first);
  expect((await overview()).of(group)).toEqual(row(group, 0, 0, 50));
  setStatus(group, "viewer", "revoked");
});

it("agrees with the dashboard's total past its limit, and with the unread totals older tabs read", async () => {
  const full = await createCommunity("Full", ["viewer"]);
  const small = await createCommunity("Small", ["viewer"]);
  for (let offset = 0; offset <= dashboardMeetupLimit; offset += 1) plan(full, "owner", "proposed", offset);
  plan(small, "owner", "proposed", 1);
  await post(small, "community");
  const { rows, of } = await overview();
  expect(of(full)?.needsReply).toBe(dashboardMeetupLimit + 1);
  const dashboard = communitiesDashboardSchema.parse(await (await app.request("/api/me/communities/dashboard", { cookie: cookie("viewer") })).json());
  expect(dashboard.needsReply).toHaveLength(dashboardMeetupLimit);
  expect(sum(rows)).toBe(dashboardMeetupLimit + 2);
  expect(dashboard.needsReplyTotal).toBe(sum(rows));
  const unread = communityUnreadTotalsSchema.parse(await (await app.request("/api/me/communities/unread", { cookie: cookie("viewer") })).json());
  expect(unread.map(({ unread: count }) => count)).toEqual(rows.filter(({ unread: count }) => count > 0).map(({ unread: count }) => count));
});
