import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { meetupDetailSchema, meetupSeriesProposalPreviewSchema, meetupWriteResultSchema } from "#contracts/meetup";
import { CommunityWakeups, memberExtensions } from "#platform/api";
import type { MemberBlocks } from "#platform/api";
import { openFeatureTestApp } from "#platform/api-testing";
import type { FeatureTestApp } from "#platform/api-testing";
import { community, membership } from "#platform/api/schema";
import { meetupMemberLifecycle } from "./meetup-member-lifecycle.js";
import { MeetupsModule } from "./meetups.module.js";
import { quietMeetupChat } from "./quiet-meetup-chat.js";
import { meetup, meetupAttendanceSharing, meetupRsvp } from "./schema.js";

const people = ["owner", "admin", "host", "alice", "bob", "outsider"] as const;
type Person = typeof people[number];
const staffRoles: Partial<Record<Person, "admin">> = { admin: "admin" };

let app: FeatureTestApp;
let communityId: string;
let otherId: string;
const blocks = new Set<string>();
const cookies = new Map<Person, string>();
const members = new Map<Person, string>();
const accounts = new Map<Person, string>();

const fakeBlocks: MemberBlocks = {
  blockedWith: (_db, _communityId, memberId) => new Set([...blocks].flatMap((pair) => {
    const [blocker, blocked] = pair.split(">");
    return blocker === memberId && blocked ? [blocked] : blocked === memberId && blocker ? [blocker] : [];
  })),
};

const cookie = (person: Person) => cookies.get(person) ?? "";
const idOf = (person: Person) => members.get(person) ?? "";
const path = (id = communityId) => "/api/communities/" + id + "/meetups";
const schedule = {
  title: "Garden walk", description: "", localStart: "2040-01-15T15:00", planningZone: "UTC",
  utcOffsetMinutes: 0, durationMinutes: 60, mode: "in-person", location: "Old gate",
};
const no = { proposalRevision: 1, expectedRsvpVersion: 0, answer: "no", participationMode: null, declineReason: null };

beforeAll(async () => {
  app = await openFeatureTestApp((db, auth) => [MeetupsModule.register(db, auth, quietMeetupChat(), memberExtensions({ blocks: fakeBlocks }))]);
  for (const person of people) {
    const email = `no-name-${person}@example.test`;
    accounts.set(person, app.register(email));
    cookies.set(person, app.signIn(email));
  }
  const owner = accounts.get("owner") ?? "";
  communityId = app.createCommunity(owner, "Name community");
  otherId = app.createCommunity(owner, "Other name community");
  members.set("owner", app.db.select({ id: membership.id }).from(membership)
    .where(and(eq(membership.communityId, communityId), eq(membership.accountId, owner))).get()?.id ?? "");
  for (const person of ["admin", "host", "alice", "bob"] as const) {
    for (const id of [communityId, otherId]) {
      const memberId = randomUUID();
      if (id === communityId) members.set(person, memberId);
      app.db.insert(membership).values({
        id: memberId, communityId: id, accountId: accounts.get(person) ?? "",
        displayName: person === "alice" && id === communityId ? "Ali in the garden" : person + (id === communityId ? "" : " elsewhere"),
        role: staffRoles[person] ?? "member", createdAt: new Date(),
      }).run();
    }
  }
});
afterAll(async () => app?.close());
beforeEach(() => blocks.clear());
afterEach(() => vi.restoreAllMocks());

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

/** A current client always states its choice with a No. */
async function reply(url: string, person: Person, json: object = {}, key?: string) {
  return (await send("PUT", url + "/rsvp", { ...no, shareNameWith: null, ...json }, person, key)).status;
}

/** Declines from a current client, then shares the name with the organizer. */
async function declineAndShare(url: string, person: Person = "alice") {
  expect(await reply(url, person)).toBe(200);
  expect(await reply(url, person, { expectedRsvpVersion: 1, shareNameWith: idOf("host") })).toBe(200);
}

const volunteered = async (url: string) => (await details(url, "host")).volunteeredNoNames;
const sharing = async (url: string, person: Person = "alice") => (await details(url, person)).ownRsvp.nameSharing;
const storedChoice = (url: string, person: Person = "alice") => app.db.select({ with: meetupRsvp.nameSharedWith }).from(meetupRsvp)
  .where(and(eq(meetupRsvp.meetupId, url.split("/").pop() ?? ""), eq(meetupRsvp.memberId, idOf(person)))).get()?.with ?? null;

function namesSwitch(enabled: boolean) {
  app.db.update(community).set({ featureSwitches: enabled ? "{}" : '{"attendee-names":"off"}' }).where(eq(community.id, communityId)).run();
}

it("saves No unnamed, and names the member to the organizer only after a separate explicit choice", async () => {
  const url = await propose();
  expect(await sharing(url)).toMatchObject({ organizerId: idOf("host"), organizerName: "host", available: true, shared: false });
  expect(await reply(url, "alice")).toBe(200);
  expect(await volunteered(url)).toEqual([]);
  expect(await sharing(url)).toMatchObject({ shared: false, needsNewReply: false });
  // Choosing a reason never grants consent.
  expect(await reply(url, "alice", { expectedRsvpVersion: 1, declineReason: "time" })).toBe(200);
  expect(await volunteered(url)).toEqual([]);

  expect(await reply(url, "alice", { expectedRsvpVersion: 2, declineReason: "time", shareNameWith: idOf("host") })).toBe(200);
  expect(await volunteered(url)).toEqual(["Ali in the garden"]);
  expect((await details(url, "alice")).ownRsvp).toMatchObject({ answer: "no", declineReason: "time", nameSharing: { shared: true } });
  // Only the organizer reads names. Owners, admins and other members get the counts alone.
  for (const person of ["owner", "admin", "alice", "bob"] as const) {
    const detail = await details(url, person);
    expect(detail.volunteeredNoNames).toBeUndefined();
    expect(detail.counts).toEqual({ yes: 0, maybe: 0, no: 1 });
    if (person !== "alice") expect(JSON.stringify(detail)).not.toContain("Ali in the garden");
  }
  // The names and the reason totals stay apart, with nothing to join them.
  const host = await details(url, "host");
  expect(host.declineReasons).toEqual({ time: 1, place: 0, notThisTime: 0, none: 0 });
  expect(JSON.stringify(host)).not.toContain(idOf("alice"));

  // Hiding keeps the answer and the reason.
  expect(await reply(url, "alice", { expectedRsvpVersion: 3, declineReason: "time" })).toBe(200);
  expect(await volunteered(url)).toEqual([]);
  expect((await details(url, "alice")).ownRsvp).toMatchObject({ answer: "no", declineReason: "time", nameSharing: { shared: false } });
});

it("rejects sharing on a first No, with another answer, and with anyone but the organizer", async () => {
  const url = await propose();
  expect(await reply(url, "alice", { shareNameWith: idOf("host") })).toBe(409);
  expect((await details(url, "alice")).ownRsvp.answer).toBeNull();
  expect(await reply(url, "alice", { answer: "yes", participationMode: "in-person", shareNameWith: idOf("host") })).toBe(400);
  expect(await reply(url, "alice", { answer: null, shareNameWith: idOf("host") })).toBe(400);
  expect(await reply(url, "alice")).toBe(200);
  for (const other of [idOf("owner"), idOf("bob"), randomUUID()]) {
    expect(await reply(url, "alice", { expectedRsvpVersion: 1, shareNameWith: other })).toBe(409);
  }
  expect(storedChoice(url)).toBeNull();
});

it("never gives consent to a reply from an older client, and lets only a fresh No share", async () => {
  const url = await propose();
  const older = { proposalRevision: 1, expectedRsvpVersion: 0, answer: "no", participationMode: null, declineReason: null };
  expect((await send("PUT", url + "/rsvp", older, "alice")).status).toBe(200);
  expect(await sharing(url)).toMatchObject({ shared: false, needsNewReply: true });
  expect(await reply(url, "alice", { expectedRsvpVersion: 1, shareNameWith: idOf("host") })).toBe(409);
  // A reason saved by the current client does not turn the old reply into an eligible one.
  expect(await reply(url, "alice", { expectedRsvpVersion: 1, declineReason: "time" })).toBe(200);
  expect(await reply(url, "alice", { expectedRsvpVersion: 2, shareNameWith: idOf("host") })).toBe(409);
  // Removing it and answering No again makes a fresh choice.
  expect(await reply(url, "alice", { expectedRsvpVersion: 2, answer: null })).toBe(200);
  expect(await reply(url, "alice", { expectedRsvpVersion: 3 })).toBe(200);
  expect(await sharing(url)).toMatchObject({ needsNewReply: false });
  expect(await reply(url, "alice", { expectedRsvpVersion: 4, shareNameWith: idOf("host") })).toBe(200);
  expect(await volunteered(url)).toEqual(["Ali in the garden"]);

  // An older client editing only the reason clears the choice.
  expect((await send("PUT", url + "/rsvp", { ...older, expectedRsvpVersion: 5, declineReason: "time" }, "alice")).status).toBe(200);
  expect(await volunteered(url)).toEqual([]);
  expect(storedChoice(url)).toBeNull();
});

it("clears the choice when the answer leaves No or the reply is removed, and starts the next No unnamed", async () => {
  const url = await propose();
  await declineAndShare(url);
  expect(await reply(url, "alice", { expectedRsvpVersion: 2, answer: "maybe", participationMode: "in-person", shareNameWith: undefined })).toBe(200);
  expect(storedChoice(url)).toBeNull();
  expect(await reply(url, "alice", { expectedRsvpVersion: 3 })).toBe(200);
  expect(await volunteered(url)).toEqual([]);
  expect(await reply(url, "alice", { expectedRsvpVersion: 4, shareNameWith: idOf("host") })).toBe(200);
  expect(await reply(url, "alice", { expectedRsvpVersion: 5, answer: null })).toBe(200);
  expect(storedChoice(url)).toBeNull();
  expect(await reply(url, "alice", { expectedRsvpVersion: 6 })).toBe(200);
  expect(await volunteered(url)).toEqual([]);
});

it("cannot restore a withdrawn choice with a stale or replayed request", async () => {
  const url = await propose();
  expect(await reply(url, "alice")).toBe(200);
  const share = { expectedRsvpVersion: 1, shareNameWith: idOf("host") };
  const key = randomUUID();
  expect(await reply(url, "alice", share, key)).toBe(200);
  expect(await reply(url, "alice", { expectedRsvpVersion: 2 })).toBe(200);
  // The replay is answered as the save it was, and saves nothing again.
  expect(await reply(url, "alice", share, key)).toBe(200);
  expect(await reply(url, "alice", share)).toBe(409);
  // The same key cannot carry a different choice.
  expect(await reply(url, "alice", { expectedRsvpVersion: 1 }, key)).toBe(409);
  expect(storedChoice(url)).toBeNull();
  expect(await volunteered(url)).toEqual([]);
  // A share raced against a withdrawal saved first is stale.
  expect(await reply(url, "alice", { expectedRsvpVersion: 3, shareNameWith: idOf("host") })).toBe(200);
  const results = await Promise.all([
    reply(url, "alice", { expectedRsvpVersion: 4 }),
    reply(url, "alice", { expectedRsvpVersion: 4, declineReason: "time", shareNameWith: idOf("host") }),
  ]);
  expect([...results].sort()).toEqual([200, 409]);
});

it("hides names and prevents new sharing for a block in either direction, without preventing a No or withdrawal", async () => {
  for (const pair of [["host", "alice"], ["alice", "host"]] as const) {
    const url = await propose();
    await declineAndShare(url);
    blocks.add(idOf(pair[0]) + ">" + idOf(pair[1]));
    expect(await volunteered(url)).toEqual([]);
    expect(await sharing(url)).toMatchObject({ available: false, shared: true });
    // A reason edit keeps the choice already saved, which stays hidden.
    expect(await reply(url, "alice", { expectedRsvpVersion: 2, declineReason: "time", shareNameWith: idOf("host") })).toBe(200);
    expect(await reply(url, "alice", { expectedRsvpVersion: 3 })).toBe(200);
    expect(await reply(url, "alice", { expectedRsvpVersion: 4, shareNameWith: idOf("host") })).toBe(409);
    blocks.clear();
    expect(await volunteered(url)).toEqual([]);
  }
  // A No first saved during a block has no choice recorded, so it needs answering again afterwards.
  const url = await propose();
  blocks.add(idOf("host") + ">" + idOf("alice"));
  expect(await reply(url, "alice")).toBe(200);
  blocks.clear();
  expect(await sharing(url)).toMatchObject({ needsNewReply: true });
});

it("shows no names and takes no new sharing with Attendee Names off, but keeps withdrawal", async () => {
  const url = await propose();
  await declineAndShare(url);
  expect(await reply(url, "bob")).toBe(200);
  namesSwitch(false);
  expect(await volunteered(url)).toBeUndefined();
  expect(await sharing(url)).toMatchObject({ available: false, shared: true });
  expect(await reply(url, "bob", { expectedRsvpVersion: 1, shareNameWith: idOf("host") })).toBe(409);
  expect(await reply(url, "alice", { expectedRsvpVersion: 2, declineReason: "time", shareNameWith: idOf("host") })).toBe(200);
  namesSwitch(true);
  expect(await volunteered(url)).toEqual(["Ali in the garden"]);
  namesSwitch(false);
  expect(await reply(url, "alice", { expectedRsvpVersion: 3 })).toBe(200);
  namesSwitch(true);
  expect(await volunteered(url)).toEqual([]);
});

it("keeps the profile's attendance setting separate from the No choice", async () => {
  const url = await propose();
  for (const shown of [true, false]) {
    app.db.delete(meetupAttendanceSharing).where(eq(meetupAttendanceSharing.memberId, idOf("alice"))).run();
    app.db.insert(meetupAttendanceSharing).values({ communityId, memberId: idOf("alice"), shown }).run();
    const fresh = await propose();
    expect(await reply(fresh, "alice")).toBe(200);
    expect(await volunteered(fresh)).toEqual([]);
    expect(await reply(fresh, "alice", { expectedRsvpVersion: 1, shareNameWith: idOf("host") })).toBe(200);
    expect(await volunteered(fresh)).toEqual(["Ali in the garden"]);
  }
  app.db.delete(meetupAttendanceSharing).where(eq(meetupAttendanceSharing.memberId, idOf("alice"))).run();
  expect(await volunteered(url)).toEqual([]);
});

it("hides an inactive member's name and clears the choice when either membership is removed", async () => {
  const url = await propose();
  await declineAndShare(url);
  app.db.update(membership).set({ status: "suspended" }).where(eq(membership.id, idOf("alice"))).run();
  expect(await volunteered(url)).toEqual([]);
  app.db.update(membership).set({ status: "active" }).where(eq(membership.id, idOf("alice"))).run();
  expect(await volunteered(url)).toEqual(["Ali in the garden"]);
  for (const person of ["alice", "host"] as const) {
    const fresh = await propose();
    await declineAndShare(fresh);
    app.db.transaction((tx) => meetupMemberLifecycle.removed?.(tx, { communityId, membershipId: idOf(person) }));
    expect(storedChoice(fresh)).toBeNull();
  }
});

it("never carries a choice to a new proposal, another series date or another community", async () => {
  const url = await propose();
  await declineAndShare(url);
  const other = await propose(schedule, path(otherId));
  expect((await details(other, "alice")).ownRsvp.answer).toBeNull();
  expect((await send("PUT", path() + "/" + other.split("/").pop() + "/rsvp", { ...no, shareNameWith: null }, "alice")).status).toBe(404);
  expect((await send("PUT", url + "/rsvp", { ...no, shareNameWith: null }, "outsider")).status).toBeGreaterThanOrEqual(400);
  expect((await send("PATCH", url, { ...schedule, localStart: "2040-01-15T16:00", expectedVersion: 1 }, "host")).status).toBe(200);
  expect(await volunteered(url)).toEqual([]);
  expect(await reply(url, "alice", { expectedRsvpVersion: 2, shareNameWith: idOf("host") })).toBe(409);
  expect(await reply(url, "alice", { proposalRevision: 2 })).toBe(200);
  expect(await volunteered(url)).toEqual([]);
});

it("never offers the organizer a choice with themselves, including on their own series date", async () => {
  const response = await send("POST", path() + "/series/preview", { ...schedule, frequency: "weekly", endDate: null }, "host");
  expect(response.status).toBe(200);
  const { revision } = meetupSeriesProposalPreviewSchema.parse(await response.json());
  const created = await send("POST", path() + "/series", { ...schedule, frequency: "weekly", endDate: null, revision }, "host");
  expect(created.status).toBe(201);
  const url = path() + "/" + meetupWriteResultSchema.parse(await created.json()).id;
  expect(await sharing(url, "host")).toBeUndefined();
  expect(await reply(url, "host")).toBe(200);
  expect(await reply(url, "host", { expectedRsvpVersion: 1, shareNameWith: idOf("host") })).toBe(409);
  await declineAndShare(url);
  expect(await volunteered(url)).toEqual(["Ali in the garden"]);
});

it("stops showing names once the Meetup is cancelled or has started", async () => {
  const url = await propose();
  await declineAndShare(url);
  expect((await send("POST", url + "/cancel", { expectedVersion: 1 }, "host")).status).toBe(200);
  expect(await volunteered(url)).toBeUndefined();
  const started = await propose();
  await declineAndShare(started);
  app.db.update(meetup).set({ startAt: new Date(Date.now() - 1_000) }).where(eq(meetup.id, started.split("/").pop() ?? "")).run();
  expect(await volunteered(started)).toBeUndefined();
  expect(await reply(started, "alice", { expectedRsvpVersion: 2 })).toBe(409);
});

it("tells only the member, and an organizer who can see them, when nothing but the name choice changes", async () => {
  const url = await propose();
  expect(await reply(url, "alice")).toBe(200);
  const everyone = vi.spyOn(CommunityWakeups.prototype, "notify");
  const some = vi.spyOn(CommunityWakeups.prototype, "notifyMembers");
  const share = async (version: number, shareNameWith: string | null) => {
    some.mockClear();
    expect(await reply(url, "alice", { expectedRsvpVersion: version, shareNameWith })).toBe(200);
    return some.mock.calls;
  };
  const both = [[communityId, [idOf("alice"), idOf("host")], "meetups"]];
  const alone = [[communityId, [idOf("alice")], "meetups"]];
  expect(await share(1, idOf("host"))).toEqual(both);
  expect(await share(2, null)).toEqual(both);
  expect(await share(3, idOf("host"))).toEqual(both);
  // A blocked organizer, or one with names switched off, hears nothing of a withdrawal.
  blocks.add(idOf("host") + ">" + idOf("alice"));
  expect(await share(4, null)).toEqual(alone);
  blocks.clear();
  expect(await share(5, idOf("host"))).toEqual(both);
  namesSwitch(false);
  expect(await share(6, null)).toEqual(alone);
  namesSwitch(true);
  expect(everyone).not.toHaveBeenCalled();
  // A new reason changes the totals, so the community is told as before.
  expect(await reply(url, "alice", { expectedRsvpVersion: 7, declineReason: "time" })).toBe(200);
  expect(everyone).toHaveBeenCalledWith(communityId, "meetups", "home");
});
