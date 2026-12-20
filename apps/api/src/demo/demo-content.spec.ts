import { afterAll, beforeAll, expect, it } from "vitest";
import type { z } from "zod";
import { chatPinsPageSchema } from "#chat/contracts";
import { chatPageSchema } from "../../../../libs/contracts/src/chat.js";
import { communitiesDashboardSchema } from "#communities/contracts";
import { communitiesSchema } from "../../../../libs/contracts/src/community.js";
import { threadDetailSchema, threadPageSchema } from "#discussions/contracts";
import { demoPersonas } from "../../../../libs/contracts/src/demo.js";
import { memberAccessListSchema, memberDirectorySchema } from "#members/contracts";
import { meetupBallotListSchema } from "#meetups/contracts";
import { meetupDetailSchema, meetupPageSchema } from "../../../../libs/contracts/src/meetup.js";
import { sharedMemberProfileSchema } from "#profile-dates/contracts";
import { and, eq, isNotNull } from "drizzle-orm";
import { communityViewSchema, memberSharingSchema } from "#contracts/community";
import * as schema from "../db/schema.js";
import { demoTimeZone } from "./demo-content.js";
import { homePath, meetupsHome } from "../testing/meetups-home.js";
import { openTestApp } from "../testing/test-app.js";
import { communityHomeSchema } from "#communities/contracts";
import { featureEnabled } from "#platform/api";
import * as platformSchema from "#platform/api/schema";
import type { TestApp } from "../testing/test-app.js";

// Community, owner, and active members.
const table = [
  ["Rummikub", "Mary B", 12], ["Mahjong 1", "Kyle G", 10], ["Mahjong 2", "Jan G", 8], ["Samba 1", "Kyle G", 18], ["Samba 2", "Mary B", 14],
  ["Poker Night", "John C", 6], ["Social Group 1", "Debbie N", 20], ["Social Group 2", "Val M", 11], ["Social Group 3", "Lisa M", 5],
] as const;

let app: TestApp;
beforeAll(async () => {
  app = await openTestApp({ demo: true });
  expect((await app.request("/api/dev/demo/reset", { method: "POST" })).status).toBe(200);
});
afterAll(async () => app?.close());

async function enter(persona: string) {
  const response = await app.request("/api/dev/demo/enter/" + persona, { method: "POST" });
  expect(response.status).toBe(200);
  const value = response.headers.getSetCookie().find((cookie) => cookie.startsWith("folkstead-demo-test.session_token="));
  if (!value) throw new Error("Expected demo session cookie");
  return value.split(";", 1).join("");
}

async function read<T extends z.ZodType>(path: string, cookie: string, parser: T): Promise<z.infer<T>> {
  const response = await app.request(path, { cookie });
  expect(response.status, path).toBe(200);
  return parser.parse(await response.json());
}

async function communityIds(cookie: string) {
  const rows = await read("/api/me/communities", cookie, communitiesSchema);
  return new Map(rows.map((row) => [row.name, row.id]));
}

function required<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error("Expected " + what);
  return value;
}

it("lists the personas with Dylan H first, then Mary B", () => {
  expect(demoPersonas.map(({ name }) => name)).toEqual(["Dylan H", "Mary B", "Kyle G", "Jan G", "John C", "Debbie N", "Val M", "Lisa M"]);
});

it("fills every community with 5 to 20 active members, the right owner, and a suspended member to restore", { timeout: 30_000 }, async () => {
  const mary = await enter("mary-b");
  const ids = await communityIds(mary);
  expect(ids.size).toBe(9);
  for (const [name, owner, size] of table) {
    const id = required(ids.get(name), name);
    const directory = await read(`/api/communities/${id}/members`, mary, memberDirectorySchema);
    expect(directory.members, name).toHaveLength(size);
    expect(size).toBeGreaterThanOrEqual(5);
    expect(size).toBeLessThanOrEqual(20);
    expect(directory.members.filter((member) => member.owner).map(({ displayName }) => displayName), name).toEqual([owner]);
    const folded = directory.members.map(({ displayName }) => displayName.toLowerCase());
    expect(new Set(folded).size).toBe(folded.length);
    if (name === "Social Group 1") expect(folded).toEqual(expect.arrayContaining(["debbie n", "debbie s"]));
  }
  const memberships = await read("/api/me/communities", mary, communitiesSchema);
  expect(memberships.filter((row) => row.membership.role === "owner").map((row) => row.name).sort()).toEqual(["Rummikub", "Samba 2"]);

  const dylan = await enter("dylan-h");
  const dylanRows = await read("/api/me/communities", dylan, communitiesSchema);
  expect(dylanRows).toHaveLength(9);
  expect(dylanRows.every((row) => row.membership.role === "member")).toBe(true);

  const kyle = await enter("kyle-g");
  const samba = required((await communityIds(kyle)).get("Samba 1"), "Samba 1");
  const access = await read(`/api/communities/${samba}/members/access`, kyle, memberAccessListSchema);
  expect(access.members.filter(({ status }) => status === "suspended").map(({ displayName }) => displayName)).toEqual(["Cheryl A"]);
  expect(access.members.filter(({ status }) => status === "active")).toHaveLength(18);

  // Everyone belongs to at least two communities and owners belong to one they do not own.
  const counts = new Map<string, number>();
  for (const row of app.db.select().from(platformSchema.membership).all()) {
    const accountId = required(row.accountId ?? undefined, "seeded member account ID");
    counts.set(accountId, (counts.get(accountId) ?? 0) + 1);
  }
  expect(counts.size).toBe(25);
  expect([...counts.values()].every((count) => count >= 2)).toBe(true);
});

it("seeds community-specific join month opt-outs and preserves changes on ordinary seed", async () => {
  const dylan = await enter("dylan-h");
  const ids = await communityIds(dylan);
  const path = (name: string) => "/api/communities/" + required(ids.get(name), name) + "/member-since-sharing/me";
  const sharing = (name: string) => read(path(name), dylan, memberSharingSchema);
  expect(await sharing("Mahjong 1")).toEqual({ shown: false });
  expect(await sharing("Rummikub")).toEqual({ shown: true });
  const changed = await app.request(path("Mahjong 1"), { cookie: dylan, method: "PUT", json: { shown: true, expectedShown: false } });
  expect(changed.status).toBe(200);
  expect((await app.request("/api/dev/demo/seed", { method: "POST" })).status).toBe(200);
  expect(await sharing("Mahjong 1")).toEqual({ shown: true });
});

it("dates demo memberships before their seeded activity and at their join notices", () => {
  const members = new Map(app.db.select().from(platformSchema.membership).all().map((member) => [member.id, member]));
  const messages = app.db.select().from(schema.chatMessage).all();
  const activity = [
    ...messages.map(({ authorId, communityId, createdAt }) => ({ memberId: authorId, communityId, createdAt, kind: "Chat" })),
    ...app.db.select().from(schema.thread).all().map(({ authorId, communityId, createdAt }) => ({ memberId: authorId, communityId, createdAt, kind: "Discussion" })),
    ...app.db.select().from(schema.reply).all().map(({ authorId, communityId, createdAt }) => ({ memberId: authorId, communityId, createdAt, kind: "reply" })),
    ...app.db.select().from(schema.meetup).all().map(({ organizerId, communityId, createdAt }) => ({ memberId: organizerId, communityId, createdAt, kind: "Meetup" })),
  ];

  for (const { memberId, communityId, createdAt, kind } of activity) {
    const member = required(members.get(memberId), kind + " member");
    expect(member.communityId, kind).toBe(communityId);
    expect(member.createdAt.getTime(), kind + " by " + member.displayName).toBeLessThanOrEqual(createdAt.getTime());
  }

  const joinNotices = messages.filter(({ noticeKind }) => noticeKind === "member-joined");
  expect(joinNotices.length).toBeGreaterThan(0);
  for (const { authorId, createdAt } of joinNotices) {
    const member = required(members.get(authorId), "join notice member");
    expect(createdAt, member.displayName).toEqual(member.createdAt);
  }
});

it("gives every persona a priority, unread chat and announcements, a change notice, and a date shared with them", { timeout: 30_000 }, async () => {
  for (const { key, name } of demoPersonas) {
    const cookie = await enter(key);
    const dashboard = await read("/api/me/communities/dashboard", cookie, communitiesDashboardSchema);
    expect(dashboard.hasCommunities, name).toBe(true);
    expect(dashboard.needsReply.length, name).toBeGreaterThan(0);
    expect(dashboard.unreadCommunityChat.length, name).toBeGreaterThan(0);
    expect(dashboard.unreadAnnouncements.length, name).toBeGreaterThan(0);

    let notices = 0;
    let selected = 0;
    for (const id of (await communityIds(cookie)).values()) {
      notices += meetupsHome(await read(homePath(id), cookie, communityHomeSchema)).changeNotices.length;
      if (selected) continue;
      const directory = await read(`/api/communities/${id}/members`, cookie, memberDirectorySchema);
      for (const { membershipId } of directory.members) {
        const profile = await read(`/api/communities/${id}/members/${membershipId}/profile`, cookie, sharedMemberProfileSchema);
        selected += profile.fields.filter(({ audience }) => audience === "selected-members").length;
        if (selected) break;
      }
    }
    expect(notices, name).toBeGreaterThan(0);
    expect(selected, name).toBeGreaterThan(0);
  }
});

it("lists upcoming, proposed, cancelled, and past meetups and an open time ballot", { timeout: 30_000 }, async () => {
  const dylan = await enter("dylan-h");
  const samba = required((await communityIds(dylan)).get("Samba 1"), "Samba 1");
  const upcoming = await read(`/api/communities/${samba}/meetups?view=upcoming`, dylan, meetupPageSchema);
  expect(new Set(upcoming.items.map(({ status }) => status))).toEqual(new Set(["confirmed", "proposed", "cancelled"]));
  expect(upcoming.changeNotices.map(({ title }) => title)).toEqual(expect.arrayContaining(["Dress rehearsal", "Beach drumming"]));
  expect(upcoming.items.find(({ title }) => title === "Saturday rehearsal")?.ownAnswer).toBeNull();
  const past = await read(`/api/communities/${samba}/meetups?view=past`, dylan, meetupPageSchema);
  expect(past.items.map(({ title }) => title)).toEqual(["Saturday rehearsal"]);
  const ballots = await read(`/api/communities/${samba}/meetup-ballots`, dylan, meetupBallotListSchema);
  expect(ballots.items).toHaveLength(1);
  expect(ballots.items[0]).toMatchObject({ state: "open", ownOptionIds: [], canVote: true });
  expect(ballots.items[0]?.options).toHaveLength(3);
});

it("gives Dylan every kind of Meetup decision in Social Group 1", { timeout: 30_000 }, async () => {
  const dylan = await enter("dylan-h");
  const social = required((await communityIds(dylan)).get("Social Group 1"), "Social Group 1");
  const list = await read(`/api/communities/${social}/meetups?view=upcoming`, dylan, meetupPageSchema);
  const proposal = async (title: string) => {
    const { id } = required(list.items.find((item) => item.title === title), title);
    return read(`/api/communities/${social}/meetups/${id}`, dylan, meetupDetailSchema);
  };
  expect(await proposal("Game and craft afternoon")).toMatchObject({ mode: "hybrid", canRsvp: true, ownRsvp: { answer: null } });
  expect(await proposal("River walk and coffee")).toMatchObject({ mode: "in-person", canRsvp: true, ownRsvp: { answer: null } });
  expect(await proposal("Soup swap")).toMatchObject({ viewerIsOrganizer: true, canConfirm: true, canRsvp: false, declineReasons: { time: 1 } });
  expect(list.changeNotices.map(({ title }) => title).sort()).toEqual(["Bowling night", "Gallery visit", "Museum morning", "Potluck in the park"]);
  const home = meetupsHome(await read(homePath(social), dylan, communityHomeSchema));
  expect(list.needsReplyTotal).toBe(2);
  expect(home.needsReplyTotal).toBe(2);
  for (const title of ["Gallery visit", "Bowling night"]) {
    const detail = await proposal(title);
    expect(detail).toMatchObject({
      status: "confirmed", ownRsvp: { answer: null },
      ownChangeNotice: { needsReply: true, change: { kind: "updated", fields: ["start"] } },
    });
    expect(list.needsReply.map(({ id }) => id)).not.toContain(detail.id);
  }
});

it("has Chat history, Announcements, pins, shares, and Discussions to browse", { timeout: 30_000 }, async () => {
  const kyle = await enter("kyle-g");
  const samba = required((await communityIds(kyle)).get("Samba 1"), "Samba 1");
  const chat = await read(`/api/communities/${samba}/chat/community/messages?afterSequence=0&limit=50`, kyle, chatPageSchema);
  expect(chat.items.length).toBeGreaterThanOrEqual(20);
  expect(new Set(chat.items.map(({ author }) => author?.id)).size).toBeGreaterThanOrEqual(10);
  expect(chat.items.some(({ reactions }) => reactions.length > 1)).toBe(true);
  expect(chat.items.some(({ quote }) => quote && !quote.unavailable)).toBe(true);
  expect(chat.items.some(({ meetup }) => meetup?.available && meetup.title === "Saturday rehearsal")).toBe(true);
  expect(chat.items.some(({ thread }) => thread?.available)).toBe(true);
  expect(chat.firstUnreadSequence).not.toBeNull();
  expect((await read(`/api/communities/${samba}/chat/community/pins`, kyle, chatPinsPageSchema)).items).toHaveLength(1);
  const announcements = await read(`/api/communities/${samba}/chat/announcements/messages?afterSequence=0&limit=50`, kyle, chatPageSchema);
  expect(announcements.items).toHaveLength(3);
  expect(announcements.items.every(({ author }) => author?.displayName === "Kyle G")).toBe(true);
  expect(announcements.items.filter(({ pinned }) => pinned)).toHaveLength(1);

  const mary = await enter("mary-b");
  // Seeded outcomes: the topic's author marked a reply, and members see it on the topic.
  const rummikub = required((await communityIds(mary)).get("Rummikub"), "Rummikub");
  const racks = required((await read(`/api/communities/${rummikub}/threads`, mary, threadPageSchema)).items.find(({ title }) => title === "Who has the extra racks?"), "racks thread");
  const rummikubChat = await read(`/api/communities/${rummikub}/chat/community/messages?afterSequence=0&limit=50`, mary, chatPageSchema);
  // Seeded activity notices: a join, one shared attendance, and one that does not name the member.
  expect(rummikubChat.items.flatMap(({ notice, author }) => notice ? [[notice.kind, author?.displayName ?? null]] : [])).toEqual([
    ["member-joined", "Kamila P"], ["meetup-attendance", "Carol S"], ["meetup-attendance", null],
  ]);
  const detail = await read(`/api/communities/${rummikub}/threads/${racks.id}`, mary, threadDetailSchema);
  expect(detail.outcome?.body).toBe("I have four in my garage.");
  expect(app.db.select().from(schema.threadOutcome).all().length).toBeGreaterThanOrEqual(2);
  const threads = new Map<string, number>();
  for (const [name, id] of await communityIds(mary)) threads.set(name, (await read(`/api/communities/${id}/threads`, mary, threadPageSchema)).items.length);
  expect(Object.fromEntries(threads)).toEqual({
    Rummikub: 3, "Mahjong 1": 2, "Mahjong 2": 2, "Samba 1": 4, "Samba 2": 3, "Poker Night": 1, "Social Group 1": 4, "Social Group 2": 2, "Social Group 3": 1,
  });
});

it("keeps communities isolated from people who do not belong", { timeout: 30_000 }, async () => {
  for (const persona of ["lisa-m", "john-c"]) {
    expect((await app.request("/api/communities/mahjong-2", { cookie: await enter(persona) })).status, persona).toBe(404);
  }
  const lisa = await enter("lisa-m");
  expect([...(await communityIds(lisa)).keys()].sort()).toEqual(["Samba 1", "Social Group 1", "Social Group 3"]);
});

it("records demo activity only through the community report and clears it on reset", { timeout: 30_000 }, async () => {
  const dylan = await enter("dylan-h");
  const kyle = await enter("kyle-g");
  const samba = await read("/api/communities/samba-1", dylan, communityViewSchema);
  const mahjong = await read("/api/communities/mahjong-1", dylan, communityViewSchema);
  const activityClaim = required(samba.activityClaim, "activity claim");
  const { membership } = platformSchema;
  const activity = () => app.db.select({ communityId: membership.communityId, displayName: membership.displayName })
    .from(membership).where(isNotNull(membership.lastActiveOn)).all();
  expect(activity()).toEqual([]);
  const report = await app.request(`/api/communities/${samba.id}/members/me/activity`, { cookie: dylan, json: { activityClaim } });
  expect(report.status).toBe(204);
  const lastActive = async (id: string) => (await read(`/api/communities/${id}/members/access`, kyle, memberAccessListSchema))
    .members.find(({ displayName }) => displayName === "Dylan H")?.lastActiveOn;
  expect(await lastActive(samba.id)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(await lastActive(mahjong.id)).toBeNull();
  expect(activity()).toEqual([{ communityId: samba.id, displayName: "Dylan H" }]);
  expect((await app.request("/api/dev/demo/seed", { method: "POST" })).status).toBe(200);
  expect(activity()).toEqual([{ communityId: samba.id, displayName: "Dylan H" }]);
  expect((await app.request("/api/dev/demo/reset", { method: "POST" })).status).toBe(200);
  expect(activity()).toEqual([]);
});

it("resets twice in a row and leaves only the fresh examples", { timeout: 30_000 }, async () => {
  const tables = [platformSchema.user, platformSchema.community, platformSchema.membership, schema.thread, schema.reply, schema.meetup, schema.meetupRsvp,
    schema.meetupChangeNotice, schema.meetupBallot, schema.meetupBallotOption, schema.meetupBallotResponse, schema.meetupBallotSelection,
    schema.chatMessage, schema.chatChange, schema.chatReaction, schema.chatReadPosition, schema.chatFeedHead, schema.chatMessageMeetup,
    schema.chatMessageThread, schema.profileDateEntry, schema.profileDateGrant, schema.profileDateField, schema.profileDateSection];
  const snapshot = () => tables.map((table) => app.db.select().from(table).all().length);
  const first = snapshot();
  expect(first.every((count) => count > 0)).toBe(true);
  const before = await enter("mary-b");
  for (let attempt = 0; attempt < 2; attempt++) expect((await app.request("/api/dev/demo/reset", { method: "POST" })).status).toBe(200);
  expect(snapshot()).toEqual(first);
  expect((await app.request("/api/session", { cookie: before })).status).toBe(401);
  expect((await communityIds(await enter("mary-b"))).size).toBe(9);
});

it("turns on celebrations for Rummikub's First Game date and posts one card for a member whose first week ends today", { timeout: 30_000 }, async () => {
  const mary = await enter("mary-b");
  const rummikub = required((await communityIds(mary)).get("Rummikub"), "Rummikub");
  const settings = required(app.db.select().from(schema.profileCelebrationSettings).where(eq(schema.profileCelebrationSettings.communityId, rummikub)).get(), "settings");
  expect(featureEnabled(required(app.db.select().from(platformSchema.community).where(eq(platformSchema.community.id, rummikub)).get(), "community"), "celebrations")).toBe(true);
  expect(app.db.select().from(schema.profileCelebrationSettings).all()).toHaveLength(1);
  const consents = app.db.select().from(schema.profileCelebrationConsent).all();
  expect(consents).toHaveLength(1);
  expect(consents[0]).toMatchObject({ communityId: rummikub, fieldId: settings.fieldId });
  const dylan = required(app.db.select().from(platformSchema.membership).where(and(
    eq(platformSchema.membership.communityId, rummikub), eq(platformSchema.membership.displayName, "Dylan H"))).get(), "Dylan H");
  expect(consents[0]?.membershipId).toBe(dylan.id);
  const fieldId = required(settings.fieldId ?? undefined, "field");
  const entry = required(app.db.select().from(schema.profileDateEntry).where(and(
    eq(schema.profileDateEntry.membershipId, dylan.id), eq(schema.profileDateEntry.fieldId, fieldId))).get(), "date");

  // The seed writes no card. Chat's publisher posts it when it is due, once, from 9:00 on the day in the community's zone.
  const chatPath = `/api/communities/${rummikub}/chat/community/messages?afterSequence=0&limit=50`;
  const celebrations = async () => (await read(chatPath, mary, chatPageSchema)).items.flatMap(({ notice, author }) =>
    notice?.kind === "celebration" ? [[author?.displayName, notice.fieldName, notice.milestone]] : []);
  expect(await celebrations()).toEqual([]);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: demoTimeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  expect(Date.parse(today + "T00:00:00Z") - Date.parse(entry.value + "T00:00:00Z")).toBe(7 * 24 * 3_600_000);
  const noon = new Date(today + "T17:00:00Z");
  app.publishDueScheduledPosts(noon);
  app.publishDueScheduledPosts(noon);
  expect(await celebrations()).toEqual([["Dylan H", "First Game", { unit: "week", count: 1 }]]);
});
