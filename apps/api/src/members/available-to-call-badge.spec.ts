import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { availableToCall } from "#usual-times/api";
import { availableToCallSettingSchema } from "#usual-times/contracts";
import { membership } from "#platform/api/schema";
import {
  addMember, blockBetween, createCommunity, createPerson, directoryBadges, insertAccount, mondayAfternoon, optedIn, optInToCall, profileBadges, setAvailability, setStatus, setSwitches,
} from "../testing/community-world.js";
import type { Person } from "../testing/community-world.js";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";

// Available to call is built on Usual Times, which Members and Profile Dates do not import, so what they show of it is tested here, on the whole app.
const feature = "available-to-call";
const on = { [feature]: "on" } as const;
let app: TestApp;
let owner: Person;
const people = new Map<string, Person>();
const person = (name: string) => people.get(name) ?? owner;

beforeAll(async () => {
  app = await openTestApp();
  owner = await createPerson(app, "atc-owner@example.test");
  for (const name of ["ann", "ben", "cat", "dan"]) people.set(name, await createPerson(app, "atc-" + name + "@example.test"));
});
afterEach(() => vi.useRealTimers());
afterAll(async () => app?.close());

/** The prepared statements that mention any of the tables Available to call reads, while `run` makes its requests. */
async function statementsAbout(tables: readonly string[], run: () => Promise<void>) {
  const prepare = vi.spyOn(app.db.$client, "prepare");
  try {
    await run();
    return prepare.mock.calls.map(([sql]) => sql).filter((sql) => tables.some((table) => sql.includes(table)));
  } finally {
    prepare.mockRestore();
  }
}

/** A community with an owner and members ann, ben, cat (all opted in), returning the ids by name. */
async function newCommunity(name: string, switches: Parameters<typeof setSwitches>[2]) {
  const communityId = await createCommunity(app, owner, name, switches);
  const ids = new Map<string, string>();
  for (const member of ["ann", "ben", "cat"]) {
    const id = addMember(app, communityId, person(member), member);
    ids.set(member, id);
    optInToCall(app, communityId, id, person(member).accountId);
  }
  return { communityId, id: (member: string) => ids.get(member) ?? "" };
}

it("shows the badge only inside the member's usual cell, only where they opted in, and to the member themself", async () => {
  const { communityId, id } = await newCommunity("Cell", on);
  const elsewhere = await createCommunity(app, owner, "Cell elsewhere", on);
  const annElsewhere = addMember(app, elsewhere, person("ann"), "Ann elsewhere");
  vi.useFakeTimers({ toFake: ["Date"], now: mondayAfternoon });
  const inside = await directoryBadges(app, communityId, owner);
  expect(inside.get(id("ann"))).toEqual([feature]);
  expect(inside.get(id("ben"))).toEqual([feature]);
  expect([...(await directoryBadges(app, elsewhere, person("ann"))).values()]).toEqual([[], []]);
  expect(await profileBadges(app, elsewhere, owner, annElsewhere)).toEqual([]);
  expect(await profileBadges(app, communityId, person("ben"), id("ann"))).toEqual([feature]);
  expect((await directoryBadges(app, communityId, person("ann"))).get(id("ann"))).toEqual([feature]);
  vi.setSystemTime(new Date("2026-12-14T17:00:00Z"));
  expect((await directoryBadges(app, communityId, owner)).get(id("ann"))).toEqual([]);
  expect(await profileBadges(app, communityId, owner, id("ann"))).toEqual([]);
});

it("returns the feature and its label from the record, and nothing else", async () => {
  const { communityId, id } = await newCommunity("Label", on);
  vi.useFakeTimers({ toFake: ["Date"], now: mondayAfternoon });
  const response = await app.request("/api/communities/" + communityId + "/members/" + id("ann") + "/profile", { cookie: owner.cookie });
  expect(await response.json()).toMatchObject({ badges: [{ feature, label: "Available to call" }] });
});

it("leaves out a suspended member and returns their badge, opt-in intact, when they are made active again", async () => {
  const { communityId, id } = await newCommunity("Suspension", on);
  vi.useFakeTimers({ toFake: ["Date"], now: mondayAfternoon });
  setStatus(app, id("cat"), "suspended");
  expect((await directoryBadges(app, communityId, owner)).has(id("cat"))).toBe(false);
  expect(await profileBadges(app, communityId, owner, id("cat"))).toBeNull();
  expect((await app.request("/api/communities/" + communityId + "/members", { cookie: person("cat").cookie })).status).toBe(404);
  expect(optedIn(app, communityId, id("cat"))).toBe(true);
  setStatus(app, id("cat"), "active");
  expect((await directoryBadges(app, communityId, owner)).get(id("cat"))).toEqual([feature]);
  expect(await profileBadges(app, communityId, owner, id("cat"))).toEqual([feature]);
});

it("keeps a suspended member's opt-in when the owner suspends them", async () => {
  const { communityId, id } = await newCommunity("Owner suspension", on);
  const suspended = await app.request("/api/communities/" + communityId + "/members/" + id("ben") + "/access", {
    method: "PATCH", cookie: owner.cookie, json: { status: "suspended", expectedAccessVersion: 0 },
  });
  expect(suspended.status).toBe(200);
  expect(optedIn(app, communityId, id("ben"))).toBe(true);
});

it("hides the badge from both members of a block and not from a third member, while Direct Messages is not asked to be on", async () => {
  const { communityId, id } = await newCommunity("Blocks", on);
  vi.useFakeTimers({ toFake: ["Date"], now: mondayAfternoon });
  blockBetween(app, communityId, id("ann"), id("ben"), id("ann"));
  for (const [viewer, subject] of [["ann", "ben"], ["ben", "ann"]] as const) {
    expect((await directoryBadges(app, communityId, person(viewer))).get(id(subject))).toEqual([]);
    expect(await profileBadges(app, communityId, person(viewer), id(subject))).toEqual([]);
  }
  expect((await directoryBadges(app, communityId, person("cat"))).get(id("ann"))).toEqual([feature]);
  expect(await profileBadges(app, communityId, person("cat"), id("ben"))).toEqual([feature]);
});

it("runs no query for the badge while the feature is off", async () => {
  const { communityId, id } = await newCommunity("Off", {});
  vi.useFakeTimers({ toFake: ["Date"], now: mondayAfternoon });
  const badgeTables = ["available_to_call", "account_usual_times"];
  const directoryTables = [...badgeTables, "direct_block"];
  const directoryStatements = await statementsAbout(directoryTables, async () => {
    expect([...(await directoryBadges(app, communityId, owner)).values()].every((badges) => badges.length === 0)).toBe(true);
    expect([...(await directoryBadges(app, communityId, owner, "/members/choices")).values()].every((badges) => badges.length === 0)).toBe(true);
  });
  expect(directoryStatements).toEqual([]);
  // Shared profile reads check blocks for contact visibility, so only badge tables stay untouched on profile reads.
  const profileStatements = await statementsAbout(badgeTables, async () => {
    expect(await profileBadges(app, communityId, owner, id("ann"))).toEqual([]);
  });
  expect(profileStatements).toEqual([]);
  // The same requests with it on do reach the tables, so the spy proves something.
  setSwitches(app, communityId, on);
  expect(await statementsAbout(directoryTables, async () => { await directoryBadges(app, communityId, owner); })).not.toEqual([]);
});

it("runs no query for the badge while staff have made it unavailable, though the owner chose it on, and it returns when staff let it follow the plan", async () => {
  const { communityId, id } = await newCommunity("Locked", on);
  vi.useFakeTimers({ toFake: ["Date"], now: mondayAfternoon });
  const badgeTables = ["available_to_call", "account_usual_times"];
  const directoryTables = [...badgeTables, "direct_block"];
  setAvailability(app, communityId, { [feature]: "unavailable" });
  const directoryStatements = await statementsAbout(directoryTables, async () => {
    expect([...(await directoryBadges(app, communityId, owner)).values()].every((badges) => badges.length === 0)).toBe(true);
  });
  expect(directoryStatements).toEqual([]);
  const profileStatements = await statementsAbout(badgeTables, async () => {
    expect(await profileBadges(app, communityId, owner, id("ann"))).toEqual([]);
  });
  expect(profileStatements).toEqual([]);
  expect(optedIn(app, communityId, id("ann"))).toBe(true);
  setAvailability(app, communityId, {});
  expect((await directoryBadges(app, communityId, owner)).get(id("ann"))).toEqual([feature]);
});

it("costs one statement for Available to call however many members the directory lists", async () => {
  const communityId = await createCommunity(app, owner, "Fifty", on);
  for (let index = 1; index < 50; index += 1) {
    const account = insertAccount(app, "atc-fifty-" + index + "@example.test");
    optInToCall(app, communityId, addMember(app, communityId, { accountId: account, cookie: "" }, "Member " + String(index).padStart(2, "0")), account);
  }
  vi.useFakeTimers({ toFake: ["Date"], now: mondayAfternoon });
  let listed = 0;
  const statements = await statementsAbout(["available_to_call"], async () => {
    const badges = await directoryBadges(app, communityId, owner);
    listed = badges.size;
    expect([...badges.values()].filter((entries) => entries.includes(feature))).toHaveLength(49);
  });
  expect(listed).toBe(50);
  expect(statements).toHaveLength(1);
});

it("removes the opt-in when a member leaves one community, even with the feature off, and when an account is deleted, everywhere", async () => {
  const first = await newCommunity("Leave A", {});
  const second = await newCommunity("Leave B", on);
  const lifecycle = app.memberLifecycle();
  const ann = person("ann");
  const annSecond = second.id("ann");
  app.db.transaction((tx) => lifecycle.left(tx, { communityId: first.communityId, membershipId: first.id("ann") }));
  expect(optedIn(app, first.communityId, first.id("ann"))).toBe(false);
  expect(optedIn(app, second.communityId, annSecond)).toBe(true);
  expect(optedIn(app, first.communityId, first.id("ben"))).toBe(true);
  app.db.transaction((tx) => lifecycle.accountDeleted(tx, ann.accountId));
  expect(optedIn(app, second.communityId, annSecond)).toBe(false);
  expect(optedIn(app, second.communityId, second.id("ben"))).toBe(true);
  expect(app.db.select().from(membership).where(eq(membership.id, annSecond)).all()).toHaveLength(1);
});

it("removes the opt-in when a member leaves while staff have made the feature unavailable", async () => {
  const { communityId, id } = await newCommunity("Locked leave", on);
  setAvailability(app, communityId, { [feature]: "unavailable" });
  app.db.transaction((tx) => app.memberLifecycle().left(tx, { communityId, membershipId: id("ann") }));
  expect(optedIn(app, communityId, id("ann"))).toBe(false);
  expect(optedIn(app, communityId, id("ben"))).toBe(true);
});

it("follows each community's own switch and opt-in for one member who belongs to two", async () => {
  const dan = person("dan");
  const a = await createCommunity(app, owner, "Two A", on);
  const b = await createCommunity(app, owner, "Two B", {});
  const inA = addMember(app, a, dan, "Dan A");
  const inB = addMember(app, b, dan, "Dan B");
  optInToCall(app, a, inA, dan.accountId);
  optInToCall(app, b, inB, dan.accountId);
  vi.useFakeTimers({ toFake: ["Date"], now: mondayAfternoon });
  const setting = (communityId: string) => app.request("/api/communities/" + communityId + "/available-to-call/me", { cookie: dan.cookie });
  expect(await profileBadges(app, a, owner, inA)).toEqual([feature]);
  expect(await profileBadges(app, b, owner, inB)).toEqual([]);
  expect(availableToCallSettingSchema.parse(await (await setting(a)).json())).toEqual({ on: true, hasUsualTimes: true });
  const hidden = await setting(b);
  expect(hidden.status).toBe(404);
  expect(await hidden.json()).toMatchObject({ code: "COMMUNITY_NOT_FOUND" });

  setSwitches(app, b, on);
  // Both on now, but the member opted in to B no longer.
  app.db.delete(availableToCall).where(eq(availableToCall.membershipId, inB)).run();
  expect(await profileBadges(app, a, owner, inA)).toEqual([feature]);
  expect(await profileBadges(app, b, owner, inB)).toEqual([]);
  expect(availableToCallSettingSchema.parse(await (await setting(b)).json())).toEqual({ on: false, hasUsualTimes: true });
  expect(availableToCallSettingSchema.parse(await (await setting(a)).json())).toEqual({ on: true, hasUsualTimes: true });
});

it("answers 404 to its setting while off, and keeps the saved choice for when the owner turns it on again", async () => {
  const { communityId, id } = await newCommunity("Kept", on);
  const path = "/api/communities/" + communityId + "/available-to-call/me";
  const ann = person("ann");
  const switchTo = async (mode: "on" | "off", expectedMode: "on" | "off") => {
    const response = await app.request("/api/communities/" + communityId + "/features/" + feature, { method: "PATCH", cookie: owner.cookie, json: { mode, expectedMode } });
    expect(response.status).toBe(200);
  };
  expect(availableToCallSettingSchema.parse(await (await app.request(path, { cookie: ann.cookie })).json())).toEqual({ on: true, hasUsualTimes: true });
  await switchTo("off", "on");
  for (const response of [await app.request(path, { cookie: ann.cookie }), await app.request(path, { method: "PUT", cookie: ann.cookie, json: { on: false } })]) {
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ code: "COMMUNITY_NOT_FOUND" });
  }
  expect(optedIn(app, communityId, id("ann"))).toBe(true);
  await switchTo("on", "off");
  expect(availableToCallSettingSchema.parse(await (await app.request(path, { cookie: ann.cookie })).json())).toEqual({ on: true, hasUsualTimes: true });
});
