import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { communityActivityWindowMs, communityHomeSchema } from "#communities/contracts";
import type { CommunityActivityItem } from "#communities/contracts";
import type { FeatureSwitches } from "#contracts/features";
import { membership } from "#platform/api/schema";
import {
  activityIdea, chatCelebration, chatMessage, chatReadPosition, meetup, meetupAttendanceSharing, meetupRsvp, meetupSeries,
  profileCelebrationConsent, profileDateField, profileDateSettings, quickInvite,
} from "../db/schema.js";
import { addMember, blockBetween, createCommunity, createPerson, setStatus, setSwitches } from "../testing/community-world.js";
import type { Person } from "../testing/community-world.js";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";

const minute = 60_000;
const day = 24 * 60 * minute;
let app: TestApp;
let owner: Person;
let viewer: Person;
let sam: Person;
let ana: Person;
let sequence = 1_000;

beforeAll(async () => {
  app = await openTestApp();
  const person = (name: string) => createPerson(app, `activity-${name}@example.test`);
  [owner, viewer, sam, ana] = await Promise.all([person("owner"), person("viewer"), person("sam"), person("ana")]);
});
afterAll(async () => app?.close());

const ago = (ms: number) => new Date(Date.now() - ms);
const ahead = (ms: number) => new Date(Date.now() + ms);

async function activity(communityId: string, person = viewer) {
  const response = await app.request(`/api/communities/${communityId}/home`, { cookie: person.cookie });
  expect(response.status).toBe(200);
  return communityHomeSchema.parse(await response.json()).recentActivity;
}
const kinds = (items: CommunityActivityItem[]) => items.map(({ kind }) => kind);
const of = <Kind extends CommunityActivityItem["kind"]>(items: CommunityActivityItem[], kind: Kind) =>
  items.filter((item): item is Extract<CommunityActivityItem, { kind: Kind }> => item.kind === kind);

/** A community with a viewer, Sam and Ana in it, and what can happen there, written at the given times. */
async function openWorld(name: string, switches: FeatureSwitches = {}) {
  const communityId = await createCommunity(app, owner, name, switches);
  const ownerRow = app.db.select({ id: membership.id }).from(membership).where(eq(membership.communityId, communityId)).get();
  if (!ownerRow) throw new Error("Missing owner membership");
  const ownerId = ownerRow.id;
  const viewerId = addMember(app, communityId, viewer, "Viewer");
  const samId = addMember(app, communityId, sam, "Sam");
  const anaId = addMember(app, communityId, ana, "Ana");

  function message(authorId: string, at: Date, values: Partial<typeof chatMessage.$inferInsert> = {}) {
    const row = {
      id: randomUUID(), communityId, feed: "community" as const, authorId, createOperationKey: randomUUID(), createFingerprint: "test",
      sequence: ++sequence, createdAt: at, updatedAt: at, ...values,
    };
    app.db.insert(chatMessage).values(row).run();
    return row;
  }
  const announce = (body: string | null, at = ago(minute), authorId = ownerId) => message(authorId, at, { feed: "announcements", body });
  const join = (memberId: string, at = ago(minute)) => message(memberId, at, { noticeKind: "member-joined" });
  function celebrate(memberId: string, at = ago(minute)) {
    const fieldId = randomUUID();
    app.db.insert(profileDateSettings).values({ communityId, revision: 1 }).onConflictDoNothing().run();
    app.db.insert(profileDateField).values({ id: fieldId, communityId, name: "Garden start", type: "date", format: "full-date", helpText: "", archived: false, position: 90 }).run();
    app.db.insert(profileCelebrationConsent).values({ communityId, membershipId: memberId, fieldId, consentedAt: at }).run();
    const row = message(memberId, at, { cardKind: "celebration" });
    app.db.insert(chatCelebration).values({ communityId, feed: "community", messageId: row.id, memberId, fieldId, startDate: "2025-01-01", day: "2026-01-01", unit: "year", count: 1 }).run();
    return { ...row, withdrawConsent: () => app.db.delete(profileCelebrationConsent).where(eq(profileCelebrationConsent.fieldId, fieldId)).run() };
  }
  function propose(title: string, values: Partial<typeof meetup.$inferInsert> = {}) {
    const at = values.createdAt ?? ago(minute);
    const row = {
      id: randomUUID(), communityId, organizerId: ownerId, createOperationKey: randomUUID(), createFingerprint: "test", title, description: "Private details",
      startAt: ahead(5 * day), planningZone: "UTC", durationMinutes: 60, mode: "in-person" as const, location: "Private place", meetingUrl: "",
      createdAt: at, updatedAt: at, ...values,
    };
    app.db.insert(meetup).values(row).run();
    return row;
  }
  function reply(meetupId: string, memberId: string, answer: "yes" | "maybe" | "no" = "yes", proposalRevision = 1) {
    const row = { communityId, meetupId, memberId, proposalRevision, answer, participationMode: answer === "no" ? null : "in-person" as const, version: 1 };
    app.db.insert(meetupRsvp).values(row).run();
  }
  /** Chat's notice of a reply, which tells Home when it was made. */
  const notice = (meetupId: string, memberId: string, at: Date) => message(memberId, at, { noticeKind: "meetup-attendance", noticeMeetupId: meetupId, noticeShared: true });
  function invite(title: string, organizerId: string, values: Partial<typeof quickInvite.$inferInsert> = {}) {
    const row = {
      id: randomUUID(), communityId, organizerId, createOperationKey: randomUUID(), createFingerprint: "test", title, startAt: ahead(60 * minute),
      mode: "in-person" as const, place: "Private corner", address: "", ...values,
    };
    app.db.insert(quickInvite).values(row).run();
    return row;
  }
  function suggest(title: string, authorId: string, values: Partial<typeof activityIdea.$inferInsert> = {}) {
    const at = values.createdAt ?? ago(minute);
    const row = {
      id: randomUUID(), communityId, authorId, title, description: "Private idea", createOperationKey: randomUUID(), createFingerprint: "test",
      createdAt: at, expiresAt: new Date(at.getTime() + 30 * day), ...values,
    };
    app.db.insert(activityIdea).values(row).run();
    return row;
  }
  const share = (memberId: string, shown: boolean) => app.db.insert(meetupAttendanceSharing).values({ communityId, memberId, shown })
    .onConflictDoUpdate({ target: [meetupAttendanceSharing.communityId, meetupAttendanceSharing.memberId], set: { shown } }).run();
  return { communityId, ownerId, viewerId, samId, anaId, message, announce, join, celebrate, propose, reply, notice, invite, suggest, share };
}

/** One of each kind, by Sam except the Meetup, which the owner organizes. */
async function openFullWorld(name: string) {
  const world = await openWorld(name, { celebrations: "on" });
  const { samId } = world;
  const planned = world.propose("Garden walk", { createdAt: ago(40 * minute) });
  world.reply(planned.id, samId);
  const replied = world.notice(planned.id, samId, ago(10 * minute));
  const announcement = world.announce("**Seed** [swap](https://example.test) on Friday", ago(20 * minute), samId);
  const joined = world.join(samId, ago(30 * minute));
  const celebrated = world.celebrate(samId, ago(15 * minute));
  const idea = world.suggest("Sketch together", samId, { createdAt: ago(50 * minute) });
  const invited = world.invite("Coffee?", samId);
  const posted = world.message(samId, ago(5 * minute), { quickInviteId: invited.id });
  return { ...world, planned, replied, announcement, joined, celebrated, idea, invited, posted };
}
const everyKind = ["quick-invite", "attendance", "celebration", "announcement", "member-joined", "meetup", "activity-idea"];

it("lists each kind newest first with only what its row needs", async () => {
  const world = await openFullWorld("Every kind");
  const items = await activity(world.communityId);
  expect(items).toEqual([
    { kind: "quick-invite", key: "quick-invite-" + world.invited.id, createdAt: world.posted.createdAt.toISOString(), inviteId: world.invited.id, title: "Coffee?", organizerName: "Sam", startAt: world.invited.startAt.toISOString() },
    { kind: "attendance", key: "attendance-" + world.planned.id, createdAt: world.replied.createdAt.toISOString(), meetupId: world.planned.id, title: "Garden walk", memberName: "Sam", otherCount: 0, startAt: world.planned.startAt.toISOString() },
    { kind: "celebration", key: "chat-" + world.celebrated.id, createdAt: world.celebrated.createdAt.toISOString(), messageId: world.celebrated.id, memberName: "Sam", milestone: { unit: "year", count: 1 }, fieldName: "Garden start" },
    { kind: "announcement", key: "chat-" + world.announcement.id, createdAt: world.announcement.createdAt.toISOString(), messageId: world.announcement.id, authorName: "Sam", excerpt: "Seed swap on Friday" },
    { kind: "member-joined", key: "chat-" + world.joined.id, createdAt: world.joined.createdAt.toISOString(), memberId: world.samId, memberName: "Sam" },
    { kind: "meetup", key: "meetup-" + world.planned.id, createdAt: world.planned.createdAt.toISOString(), meetupId: world.planned.id, title: "Garden walk" },
    { kind: "activity-idea", key: "activity-idea-" + world.idea.id, createdAt: world.idea.createdAt.toISOString(), ideaId: world.idea.id, title: "Sketch together", authorName: "Sam" },
  ]);
  expect(JSON.stringify(items)).not.toContain("Private");
});

it("keeps the newest 30 across areas, with a stable order for items from the same moment", async () => {
  const { communityId, announce, propose } = await openWorld("Busy");
  const same = ago(minute);
  for (let index = 0; index < 20; index++) {
    announce("Same moment", same);
    propose("Same moment", { createdAt: same });
  }
  const newest = propose("Newest", { createdAt: ago(1_000) });
  const oldest = announce("Oldest", ago(day));
  const items = await activity(communityId);
  expect(items).toHaveLength(30);
  expect(items[0]?.key).toBe("meetup-" + newest.id);
  expect(items.map(({ key }) => key)).not.toContain("chat-" + oldest.id);
  const tied = items.slice(1).map(({ key }) => key);
  expect(tied).toEqual([...tied].sort().reverse());
  expect((await activity(communityId)).map(({ key }) => key)).toEqual(items.map(({ key }) => key));
});

it("leaves out what is older than 30 days", async () => {
  const { communityId, samId, announce, join, celebrate, propose, suggest, reply, notice } = await openWorld("Window", { celebrations: "on" });
  const old = ago(communityActivityWindowMs + minute);
  announce("Old news", old);
  join(samId, old);
  celebrate(samId, old);
  const planned = propose("Old plan", { createdAt: old });
  suggest("Old idea", samId, { createdAt: old, expiresAt: ahead(day) });
  reply(planned.id, samId);
  expect(await activity(communityId)).toEqual([]);
  // The Meetup is old, but a reply made today is news.
  notice(planned.id, samId, ago(minute));
  expect(kinds(await activity(communityId))).toEqual(["attendance"]);
  announce("Just inside", new Date(old.getTime() + 2 * minute));
  expect(kinds(await activity(communityId))).toEqual(["attendance", "announcement"]);
});

it("shortens an announcement to 160 characters of plain text, and keeps one without text", async () => {
  const { communityId, announce } = await openWorld("Excerpts");
  announce("**" + "word ".repeat(60).trim() + "**", ago(minute));
  announce(null, ago(2 * minute));
  const [long, empty] = of(await activity(communityId), "announcement");
  expect(long?.excerpt?.length).toBeGreaterThan(150);
  expect(long?.excerpt?.length).toBeLessThanOrEqual(160);
  expect(long?.excerpt).toMatch(/^word word/);
  expect(empty?.excerpt).toBeNull();
});

it("follows each feature's switch, off and on again", async () => {
  const { communityId } = await openFullWorld("Switches");
  const without = async (switches: FeatureSwitches) => {
    setSwitches(app, communityId, { celebrations: "on", ...switches });
    const shown = kinds(await activity(communityId));
    return everyKind.filter((kind) => !shown.some((item) => item === kind)).sort();
  };
  expect(await without({})).toEqual([]);
  expect(await without({ announcements: "off" })).toEqual(["announcement"]);
  expect(await without({ "join-notices": "off" })).toEqual(["member-joined"]);
  expect(await without({ celebrations: "off" })).toEqual(["celebration"]);
  expect(await without({ "attendee-names": "off" })).toEqual(["attendance"]);
  expect(await without({ chat: "off" })).toEqual(["announcement", "celebration", "member-joined"]);
  expect(await without({ meetups: "off" })).toEqual(["activity-idea", "attendance", "meetup", "quick-invite"]);
  expect(await without({ chat: "off", meetups: "off" })).toEqual([...everyKind].sort());
  expect(await without({})).toEqual([]);
});

it("hides everything in Chat from before the viewer's history floor", async () => {
  const { communityId, viewerId, samId, anaId, announce, join, celebrate } = await openWorld("After joining", { celebrations: "on" });
  const announcement = announce("Before you joined", ago(50 * minute));
  join(samId, ago(49 * minute));
  const celebration = celebrate(samId, ago(48 * minute));
  app.db.insert(chatReadPosition).values([
    { communityId, memberId: viewerId, feed: "announcements", sequence: announcement.sequence, historyFloor: announcement.sequence, updatedAt: new Date() },
    { communityId, memberId: viewerId, feed: "community", sequence: celebration.sequence, historyFloor: celebration.sequence, updatedAt: new Date() },
  ]).run();
  expect(await activity(communityId)).toEqual([]);
  // A member with the full history still sees it.
  expect(kinds(await activity(communityId, ana))).toEqual(["celebration", "member-joined", "announcement"]);
  const after = [announce("After you joined", ago(3 * minute)), join(anaId, ago(2 * minute)), celebrate(anaId, ago(minute))];
  expect((await activity(communityId)).map(({ key }) => key)).toEqual(after.map(({ id }) => "chat-" + id).reverse());
});

it("drops a removed announcement and a celebration whose member withdrew consent", async () => {
  const { communityId, samId, celebrate } = await openWorld("Removed", { celebrations: "on" });
  const celebration = celebrate(samId);
  expect((await app.request(`/api/communities/${communityId}/chat/announcements/messages`, {
    cookie: owner.cookie, headers: { "idempotency-key": randomUUID() }, json: { body: "Posted by mistake" },
  })).status).toBe(201);
  const [announcement] = of(await activity(communityId), "announcement");
  expect(announcement?.excerpt).toBe("Posted by mistake");
  expect(kinds(await activity(communityId))).toEqual(["announcement", "celebration"]);
  expect((await app.request(`/api/communities/${communityId}/chat/announcements/messages/${announcement?.messageId}`, {
    cookie: owner.cookie, method: "DELETE", json: { expectedVersion: 1, operationKey: randomUUID() },
  })).status).toBe(200);
  expect(kinds(await activity(communityId))).toEqual(["celebration"]);
  celebration.withdrawConsent();
  expect(await activity(communityId)).toEqual([]);
});

it("shows a standing series once, however many dates are added to it", async () => {
  const { communityId, ownerId, propose } = await openWorld("Series");
  const series = (dates: { createdAt: Date; status?: "proposed" | "cancelled" }[]) => {
    const id = randomUUID();
    app.db.insert(meetupSeries).values({ id, communityId, organizerId: ownerId, planningZone: "UTC" }).run();
    return dates.map(({ createdAt, status = "proposed" }, index) => propose("Weekly walk", { seriesId: id, seriesOrdinal: index, startAt: ahead((index + 1) * 7 * day), createdAt, status }));
  };
  const recent = series([{ createdAt: ago(20 * day) }, { createdAt: ago(13 * day) }, { createdAt: ago(6 * day) }]);
  // Only the dates added by the automatic refill are recent, so this series is not news.
  series([{ createdAt: ago(60 * day) }, { createdAt: ago(minute) }]);
  const replaced = series([{ createdAt: ago(10 * day), status: "cancelled" }, { createdAt: ago(9 * day) }]);
  const single = propose("One-off");
  propose("Called off", { status: "cancelled" });
  expect((await activity(communityId)).map(({ key }) => key)).toEqual([single, replaced[1], recent[0]].map((row) => "meetup-" + row?.id));
});

it("lists only open quick invites and ideas, and places an invite without a post in Chat by its start", async () => {
  const { communityId, samId, invite, suggest } = await openWorld("Open only");
  invite("Cancelled", samId, { cancelledAt: new Date() });
  invite("Started", samId, { startAt: ago(minute) });
  const open = invite("Open", samId);
  suggest("Closed", samId, { closedAt: new Date() });
  suggest("Expired", samId, { createdAt: ago(5 * day), expiresAt: ago(minute) });
  const idea = suggest("Idea", samId);
  const items = await activity(communityId);
  expect(items.map(({ key }) => key)).toEqual(["activity-idea-" + idea.id, "quick-invite-" + open.id]);
  expect(items[1]?.createdAt).toBe(new Date(open.startAt.getTime() - day).toISOString());
});

it("groups the Yes replies to a Meetup's current proposal, naming only members who share attendance", async () => {
  const { communityId, viewerId, samId, anaId, propose, reply, notice, share } = await openWorld("Attendance");
  const planned = propose("Potluck", { createdAt: ago(5 * day), proposalRevision: 2 });
  const attendance = async () => of(await activity(communityId), "attendance").map(({ memberName, otherCount }) => ({ memberName, otherCount }));
  reply(planned.id, samId, "yes", 1);
  reply(planned.id, viewerId, "maybe", 2);
  expect(await attendance()).toEqual([]);

  reply(planned.id, samId, "yes", 2);
  reply(planned.id, anaId, "yes", 2);
  notice(planned.id, samId, ago(2 * minute));
  notice(planned.id, anaId, ago(minute));
  expect(await attendance()).toEqual([{ memberName: "Ana", otherCount: 1 }]);
  // A member who hides their name is neither named nor counted.
  share(anaId, false);
  expect(await attendance()).toEqual([{ memberName: "Sam", otherCount: 0 }]);
  share(samId, false);
  expect(await attendance()).toEqual([]);
  share(samId, true);
  share(anaId, true);
  expect(await attendance()).toEqual([{ memberName: "Ana", otherCount: 1 }]);
  app.db.update(meetup).set({ status: "cancelled" }).where(eq(meetup.id, planned.id)).run();
  expect(await attendance()).toEqual([]);
});

it("leaves out members with a block in either direction, and members who are inactive", async () => {
  for (const blocker of ["viewer", "sam"] as const) {
    const { communityId, viewerId, samId } = await openFullWorld("Blocked by " + blocker);
    expect(kinds(await activity(communityId))).toEqual(everyKind);
    blockBetween(app, communityId, viewerId, samId, blocker === "viewer" ? viewerId : samId);
    // Only the owner's Meetup is left; everyone else still sees Sam.
    expect(kinds(await activity(communityId))).toEqual(["meetup"]);
    expect(kinds(await activity(communityId, ana))).toEqual(everyKind);
  }
  const { communityId, samId } = await openFullWorld("Suspended");
  setStatus(app, samId, "suspended");
  expect(kinds(await activity(communityId))).toEqual(["meetup"]);
  setStatus(app, samId, "active");
  expect(kinds(await activity(communityId))).toEqual(everyKind);
});

it("leaves out replies to a blocked organizer's Meetup, and replies from a member the organizer has a block with", async () => {
  const { communityId, ownerId, viewerId, samId, anaId, propose, reply } = await openWorld("Organizer blocks");
  const bySam = propose("Sam's picnic", { organizerId: samId });
  const byOwner = propose("Owner's picnic", { createdAt: ago(2 * minute) });
  reply(bySam.id, anaId);
  reply(byOwner.id, anaId);
  blockBetween(app, communityId, viewerId, samId, samId);
  blockBetween(app, communityId, ownerId, anaId, anaId);
  expect((await activity(communityId)).map(({ key }) => key)).toEqual(["meetup-" + byOwner.id]);
});

it("keeps each community's activity to its own members", async () => {
  const here = await openFullWorld("Here");
  const there = await openWorld("There");
  const own = there.announce("Only there");
  expect((await activity(there.communityId)).map(({ key }) => key)).toEqual(["chat-" + own.id]);
  expect((await activity(here.communityId)).map(({ key }) => key)).not.toContain("chat-" + own.id);
  app.db.update(membership).set({ status: "revoked" }).where(eq(membership.id, there.viewerId)).run();
  expect((await app.request(`/api/communities/${there.communityId}/home`, { cookie: viewer.cookie })).status).toBe(404);
});
