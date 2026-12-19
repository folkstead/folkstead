import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { expect, it, vi } from "vitest";
import { communitiesDashboardSchema } from "#communities/contracts";
import { chatPinsPageSchema, chatSearchPageSchema, chatUnreadSummarySchema } from "#chat/contracts";
import { chatChangesSchema, chatPageSchema } from "../../../../libs/contracts/src/chat.js";
import type { ChatFeed } from "../../../../libs/contracts/src/chat.js";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { attendanceSharingSchema } from "#meetups/contracts";
import { generatedInvitationSchema } from "#invitations/contracts";
import { meetupDetailSchema, meetupWriteResultSchema } from "../../../../libs/contracts/src/meetup.js";
import { chatMessage, meetupRsvp } from "../db/schema.js";
import { openTestApp } from "../testing/test-app.js";
import { membership, user } from "#platform/api/schema";
import { recordAttendance, recordMemberJoined } from "#chat/api";

const people = ["owner", "alice", "bob", "carol", "dave", "erin", "newcomer", "outsider"] as const;
type Person = (typeof people)[number];
const schedule = {
  title: "Garden walk", description: "Bring boots", localStart: "2040-01-15T15:00", planningZone: "America/New_York",
  utcOffsetMinutes: -300, durationMinutes: 60, mode: "in-person", location: "Old gate room",
};
// Every scenario registers and signs in eight people, and password hashing is slow on a busy runner.
const heavy = { timeout: 30_000 };
const soon = () => new Date(Date.now() + 9_000);
const later = () => new Date(Date.now() + 11_000);

async function openScenario(options: { attendanceNoticeDelayMs?: number } = {}) {
  const app = await openTestApp(options);
  const cookies = new Map<Person, string>();
  for (const person of people) {
    const email = `notice-${person}@example.test`;
    await app.register(email);
    cookies.set(person, await app.signIn(email));
  }
  const cookie = (person: Person) => {
    const value = cookies.get(person);
    if (!value) throw new Error("Missing cookie " + person);
    return value;
  };
  const accountId = (person: Person) => {
    const row = app.db.select({ id: user.id }).from(user).where(eq(user.email, `notice-${person}@example.test`)).get();
    if (!row) throw new Error("Missing account " + person);
    return row.id;
  };
  const base = (communityId: string, feed: ChatFeed = "community") => `/api/communities/${communityId}/chat/${feed}`;

  async function createCommunity(name: string, owner: Person = "owner") {
    const response = await app.request("/api/communities", {
      cookie: cookie(owner), headers: { "idempotency-key": randomUUID() },
      json: { name, purpose: "Talk together", guidelines: "Be kind", displayName: "Owner", theme: "grove" },
    });
    expect(response.status).toBe(201);
    return communitySchema.parse(await response.json()).id;
  }
  // Direct memberships carry no join notice, so attendance cases start from a quiet feed.
  function addMember(communityId: string, person: Person, displayName: string) {
    const id = randomUUID();
    app.db.insert(membership).values({ id, communityId, accountId: accountId(person), displayName, role: "member", createdAt: new Date() }).run();
    return id;
  }
  async function join(communityId: string, person: Person, displayName: string, owner: Person = "owner") {
    const generated = await app.request(`/api/communities/${communityId}/invitations/generate`, { cookie: cookie(owner), json: { email: `notice-${person}@example.test` } });
    expect(generated.status).toBe(201);
    const token = new URL(generatedInvitationSchema.parse(await generated.json()).url).pathname.split("/").at(-1);
    const accepted = await app.request(`/api/invitations/${token}/accept`, {
      cookie: cookie(person), json: { displayName, guidelinesAccepted: true, guidelines: "Be kind" },
    });
    expect(accepted.status).toBe(201);
  }
  /** The member's "Show my name on Meetups I'm attending" setting, read first so the write is never stale. */
  async function setAttendanceShown(communityId: string, person: Person, shown: boolean) {
    const url = `/api/communities/${communityId}/attendance-sharing/me`;
    const current = attendanceSharingSchema.parse(await (await app.request(url, { cookie: cookie(person) })).json());
    const response = await app.request(url, { method: "PUT", cookie: cookie(person), json: { shown, expectedShown: current.shown } });
    expect(response.status).toBe(200);
  }
  async function createMeetup(communityId: string, owner: Person = "owner", title = schedule.title) {
    const response = await app.request(`/api/communities/${communityId}/meetups`, {
      cookie: cookie(owner), headers: { "idempotency-key": randomUUID() }, json: { ...schedule, title },
    });
    expect(response.status).toBe(201);
    return meetupWriteResultSchema.parse(await response.json()).id;
  }
  async function rsvp(communityId: string, meetupId: string, person: Person, answer: "yes" | "maybe" | "no") {
    const url = `/api/communities/${communityId}/meetups/${meetupId}`;
    const current = meetupDetailSchema.parse(await (await app.request(url, { cookie: cookie(person) })).json());
    const response = await app.request(url + "/rsvp", {
      method: "PUT", cookie: cookie(person), headers: { "idempotency-key": randomUUID() },
      json: {
        proposalRevision: current.proposalRevision, expectedRsvpVersion: current.ownRsvp.version, answer,
        participationMode: answer === "no" ? null : "in-person", declineReason: null,
      },
    });
    expect(response.status).toBe(200);
  }
  async function pageText(communityId: string, person: Person, feed: ChatFeed = "community", query = "") {
    const response = await app.request(base(communityId, feed) + "/messages" + query, { cookie: cookie(person) });
    expect(response.status).toBe(200);
    return response.text();
  }
  async function page(communityId: string, person: Person, feed: ChatFeed = "community") {
    return chatPageSchema.parse(JSON.parse(await pageText(communityId, person, feed)));
  }
  async function changesText(communityId: string, person: Person, after: number, feed: ChatFeed = "community") {
    const response = await app.request(base(communityId, feed) + `/changes?after=${after}`, { cookie: cookie(person) });
    expect(response.status).toBe(200);
    return response.text();
  }
  async function changes(communityId: string, person: Person, after: number, feed: ChatFeed = "community") {
    return chatChangesSchema.parse(JSON.parse(await changesText(communityId, person, after, feed)));
  }
  async function unread(communityId: string, person: Person) {
    const response = await app.request(`/api/communities/${communityId}/chat/unread`, { cookie: cookie(person) });
    expect(response.status).toBe(200);
    return chatUnreadSummarySchema.parse(await response.json());
  }
  const notices = async (communityId: string, person: Person = "owner") => (await page(communityId, person)).items.filter(({ notice }) => notice);
  return { app, cookie, base, createCommunity, addMember, join, createMeetup, rsvp, setAttendanceShown, page, pageText, changes, changesText, unread, notices };
}

it("announces a join in Community Chat only, never for the creator, and never as unread", heavy, async () => {
  const { app, cookie, createCommunity, join, page, changes, unread } = await openScenario();
  try {
    const communityId = await createCommunity("Joiners");
    expect(await page(communityId, "owner")).toMatchObject({ items: [], feedHead: 0, changeCursor: 0 });

    await join(communityId, "newcomer", "Newcomer");

    for (const person of ["owner", "newcomer"] as const) {
      const snapshot = await page(communityId, person);
      expect(snapshot).toMatchObject({ feedHead: 1, changeCursor: 1, unreadCount: 0, firstUnreadSequence: null, hasOlder: false, hasNewer: false });
      expect(snapshot.items).toHaveLength(1);
      expect(snapshot.items[0]).toMatchObject({
        sequence: 1, body: null, author: { displayName: "Newcomer" }, notice: { kind: "member-joined" }, isOwn: false, removed: false,
        quote: null, meetup: null, thread: null, pinned: false, reactions: [],
      });
    }
    const caught = await changes(communityId, "owner", 0);
    expect(caught.changes.map(({ kind, message }) => [kind, message.notice])).toEqual([["created", { kind: "member-joined" }]]);

    expect(await unread(communityId, "owner")).toEqual({ announcements: 0, community: 0 });
    for (const person of ["owner", "newcomer"] as const) {
      const dashboard = await app.request("/api/me/communities/dashboard", { cookie: cookie(person) });
      expect(communitiesDashboardSchema.parse(await dashboard.json()).unreadCommunityChat).toEqual([]);
    }
    // Announcements has no notices.
    expect(await page(communityId, "owner", "announcements")).toMatchObject({ items: [], feedHead: 0, changeCursor: 0 });
    expect(await changes(communityId, "owner", 0, "announcements")).toMatchObject({ changes: [] });
  } finally {
    await app.close();
  }
});

it("posts an attendance notice only after the delay, once, and withdraws it when the answer leaves Yes", heavy, async () => {
  const { app, createCommunity, addMember, createMeetup, rsvp, page, changes, notices } = await openScenario();
  try {
    const communityId = await createCommunity("Attendance");
    addMember(communityId, "alice", "Alice");
    addMember(communityId, "bob", "Bob");
    const meetupId = await createMeetup(communityId);

    await rsvp(communityId, meetupId, "alice", "yes");
    expect(await notices(communityId)).toEqual([]);
    expect(app.publishDueAttendance(soon())).toBe(0);
    expect(await notices(communityId)).toEqual([]);
    expect(app.publishDueAttendance(later())).toBe(1);
    const [posted] = await notices(communityId);
    expect(posted).toMatchObject({
      sequence: 1, body: null, author: { displayName: "Alice" }, removed: false, reactions: [], pinned: false, quote: null,
      notice: { kind: "meetup-attendance", meetup: { id: meetupId, title: "Garden walk" }, attendanceShared: true },
    });
    expect((await changes(communityId, "owner", 0)).changes.map(({ kind, message }) => [kind, message.id])).toEqual([["created", posted?.id]]);

    // Answering Yes again, even with a different participation record, never adds a second notice.
    await rsvp(communityId, meetupId, "alice", "yes");
    app.publishDueAttendance(later());
    expect(await notices(communityId)).toHaveLength(1);

    // Repeated Yes answers inside the window are one notice.
    await rsvp(communityId, meetupId, "bob", "yes");
    await rsvp(communityId, meetupId, "bob", "yes");
    await rsvp(communityId, meetupId, "bob", "yes");
    expect(app.publishDueAttendance(later())).toBe(1);
    expect(await notices(communityId)).toHaveLength(2);
    expect(app.publishDueAttendance(later())).toBe(0);

    // Leaving Yes removes the notice and tells live clients.
    const before = await page(communityId, "owner");
    await rsvp(communityId, meetupId, "alice", "no");
    const after = await page(communityId, "owner");
    expect(after.items.map(({ id }) => id)).not.toContain(posted?.id);
    expect(after.items).toHaveLength(1);
    const removal = (await changes(communityId, "owner", before.changeCursor)).changes;
    expect(removal.map(({ kind }) => kind)).toEqual(["removed"]);
    expect(removal[0]?.message).toMatchObject({ id: posted?.id, removed: true, notice: { kind: "meetup-attendance" } });

    // Yes again posts a fresh notice at the end of the feed; there is still one per member.
    await rsvp(communityId, meetupId, "alice", "yes");
    app.publishDueAttendance(later());
    const restored = await notices(communityId);
    expect(restored.map(({ author }) => author?.displayName)).toEqual(["Bob", "Alice"]);
    expect(restored[1]?.id).not.toBe(posted?.id);
    expect((await page(communityId, "owner")).items).toHaveLength(2);

    // A message is a message; withdrawing Maybe also removes it.
    await rsvp(communityId, meetupId, "alice", "maybe");
    expect(await notices(communityId)).toHaveLength(1);
  } finally {
    await app.close();
  }
});

it("posts nothing when the answer leaves Yes inside the window", heavy, async () => {
  const { app, createCommunity, addMember, createMeetup, rsvp, page, notices } = await openScenario();
  try {
    const communityId = await createCommunity("Changed mind");
    addMember(communityId, "carol", "Carol");
    const meetupId = await createMeetup(communityId);
    await rsvp(communityId, meetupId, "carol", "yes");
    await rsvp(communityId, meetupId, "carol", "no");
    expect(app.db.select({ due: meetupRsvp.chatNoticeDueAt }).from(meetupRsvp).all().every(({ due }) => due === null)).toBe(true);
    expect(app.publishDueAttendance(later())).toBe(0);
    expect(await notices(communityId)).toEqual([]);
    expect(await page(communityId, "owner")).toMatchObject({ items: [], feedHead: 0, changeCursor: 0 });
  } finally {
    await app.close();
  }
});

it("does not name a member who hides their attendance, in pages or in the change feed", heavy, async () => {
  const { app, createCommunity, addMember, createMeetup, rsvp, setAttendanceShown, pageText, changes, changesText } = await openScenario();
  try {
    const communityId = await createCommunity("Private attendance");
    const quietId = addMember(communityId, "dave", "Quietmember");
    const meetupId = await createMeetup(communityId);
    await setAttendanceShown(communityId, "dave", false);
    await rsvp(communityId, meetupId, "dave", "yes");
    app.publishDueAttendance(later());

    for (const person of ["owner", "dave"] as const) {
      const text = await pageText(communityId, person);
      const [item] = chatPageSchema.parse(JSON.parse(text)).items;
      expect(item).toMatchObject({ author: null, isOwn: false, notice: { kind: "meetup-attendance", attendanceShared: false } });
      expect(text).not.toContain("Quietmember");
      // The member's own page names their membership as the viewer; nobody else's does.
      if (person === "owner") expect(text).not.toContain(quietId);
    }
    const created = await changesText(communityId, "owner", 0);
    expect(created).not.toContain("Quietmember");
    expect(created).not.toContain(quietId);

    // Turning the setting on reveals the name through a change; turning it off again removes it from the next change.
    const cursor = (await changes(communityId, "owner", 0)).capturedCursor;
    await setAttendanceShown(communityId, "dave", true);
    const shared = (await changes(communityId, "owner", cursor)).changes;
    expect(shared.map(({ kind }) => kind)).toEqual(["meetup-updated"]);
    expect(shared[0]?.message).toMatchObject({ version: 2, author: { displayName: "Quietmember" }, notice: { attendanceShared: true } });
    await setAttendanceShown(communityId, "dave", false);
    const unshared = await changesText(communityId, "owner", cursor + 1);
    expect(unshared).not.toContain("Quietmember");
    expect(chatChangesSchema.parse(JSON.parse(unshared)).changes[0]?.message).toMatchObject({ version: 3, author: null, notice: { attendanceShared: false } });
  } finally {
    await app.close();
  }
});

it("names a member in a published notice by default, and only in the community where the setting is on", heavy, async () => {
  const { app, createCommunity, addMember, createMeetup, rsvp, setAttendanceShown, pageText } = await openScenario();
  try {
    const first = await createCommunity("First");
    const second = await createCommunity("Second");
    for (const id of [first, second]) addMember(id, "dave", "Dave in " + (id === first ? "first" : "second"));
    const firstMeetup = await createMeetup(first);
    const secondMeetup = await createMeetup(second);
    await setAttendanceShown(first, "dave", false);
    await rsvp(first, firstMeetup, "dave", "yes");
    await rsvp(second, secondMeetup, "dave", "yes");
    app.publishDueAttendance(later());
    expect(await pageText(first, "owner")).not.toContain("Dave in first");
    expect(await pageText(second, "owner")).toContain("Dave in second");
  } finally {
    await app.close();
  }
});

it("follows the Meetup's title and publishes overdue notices when the API starts", heavy, async () => {
  const { app, cookie, createCommunity, addMember, createMeetup, rsvp, changes, notices } = await openScenario();
  try {
    const communityId = await createCommunity("Titles");
    addMember(communityId, "erin", "Erin");
    const meetupId = await createMeetup(communityId);
    await rsvp(communityId, meetupId, "erin", "yes");
    // Pretend the API was down when the notice came due.
    app.db.update(meetupRsvp).set({ chatNoticeDueAt: new Date(Date.now() - 1_000) }).run();
    await app.restart();
    const [posted] = await notices(communityId);
    expect(posted).toMatchObject({ author: { displayName: "Erin" }, notice: { meetup: { title: "Garden walk" } } });
    expect(app.db.select({ due: meetupRsvp.chatNoticeDueAt }).from(meetupRsvp).all()).toEqual([{ due: null }]);

    const cursor = (await changes(communityId, "owner", 0)).capturedCursor;
    const current = meetupDetailSchema.parse(await (await app.request(`/api/communities/${communityId}/meetups/${meetupId}`, { cookie: cookie("owner") })).json());
    const edited = await app.request(`/api/communities/${communityId}/meetups/${meetupId}`, {
      method: "PATCH", cookie: cookie("owner"), headers: { "idempotency-key": randomUUID() },
      json: { ...schedule, title: "Late garden walk", expectedVersion: current.version },
    });
    expect(edited.status).toBe(200);
    const updated = (await changes(communityId, "owner", cursor)).changes;
    expect(updated.map(({ kind }) => kind)).toEqual(["meetup-updated"]);
    expect(updated[0]?.message.notice).toMatchObject({ meetup: { title: "Late garden walk" } });
  } finally {
    await app.close();
  }
});

it("publishes from its own timer once the delay has passed", heavy, async () => {
  const { app, createCommunity, addMember, createMeetup, rsvp, notices } = await openScenario({ attendanceNoticeDelayMs: 40 });
  try {
    const communityId = await createCommunity("Timer");
    addMember(communityId, "alice", "Alice");
    const meetupId = await createMeetup(communityId);
    await rsvp(communityId, meetupId, "alice", "yes");
    await vi.waitFor(async () => { expect(await notices(communityId)).toHaveLength(1); }, { timeout: 5_000, interval: 25 });
  } finally {
    await app.close();
  }
});

it("keeps notices out of unread counts, search, and pins", heavy, async () => {
  const { app, cookie, base, createCommunity, addMember, createMeetup, rsvp, page, unread } = await openScenario();
  try {
    const communityId = await createCommunity("Quiet notices");
    addMember(communityId, "alice", "Alice");
    addMember(communityId, "bob", "Bob");
    const meetupId = await createMeetup(communityId, "owner", "Searchable walk");
    await rsvp(communityId, meetupId, "bob", "yes");
    app.publishDueAttendance(later());

    expect(await unread(communityId, "alice")).toEqual({ announcements: 0, community: 0 });
    expect(await page(communityId, "alice")).toMatchObject({ unreadCount: 0, firstUnreadSequence: null, readSequence: 0 });
    expect(communitiesDashboardSchema.parse(await (await app.request("/api/me/communities/dashboard", { cookie: cookie("alice") })).json()).unreadCommunityChat).toEqual([]);

    const sent = await app.request(base(communityId) + "/messages", { cookie: cookie("owner"), headers: { "idempotency-key": randomUUID() }, json: { body: "Hello garden" } });
    expect(sent.status).toBe(201);
    const snapshot = await page(communityId, "alice");
    expect(snapshot).toMatchObject({ unreadCount: 1, firstUnreadSequence: 2 });
    expect(snapshot.items.map(({ notice }) => notice?.kind ?? "message")).toEqual(["meetup-attendance", "message"]);

    // Advancing the read position past a notice is allowed and changes nothing about what counts as unread.
    expect((await app.request(base(communityId) + "/read", { cookie: cookie("alice"), method: "PUT", json: { sequence: 1 } })).status).toBe(200);
    expect(await unread(communityId, "alice")).toEqual({ announcements: 0, community: 1 });

    for (const q of ["Searchable", "attending", "Bob"]) {
      const search = chatSearchPageSchema.parse(await (await app.request(`/api/communities/${communityId}/chat/search?q=${q}`, { cookie: cookie("alice") })).json());
      expect(search.items).toEqual([]);
    }
    expect(chatPinsPageSchema.parse(await (await app.request(base(communityId) + "/pins", { cookie: cookie("alice") })).json()).items).toEqual([]);
  } finally {
    await app.close();
  }
});

it("rejects every action on a notice and keeps notices inside their community", heavy, async () => {
  const { app, cookie, base, createCommunity, addMember, createMeetup, rsvp, page, changes, pageText } = await openScenario();
  try {
    const communityId = await createCommunity("Actions");
    const otherId = await createCommunity("Elsewhere", "outsider");
    addMember(communityId, "alice", "Alice");
    addMember(communityId, "bob", "Bob");
    addMember(otherId, "alice", "Alice elsewhere");
    const meetupId = await createMeetup(communityId);
    const otherMeetupId = await createMeetup(otherId, "outsider", "Hidden walk");
    await rsvp(communityId, meetupId, "alice", "yes");
    await rsvp(otherId, otherMeetupId, "alice", "yes");
    app.publishDueAttendance(later());

    const [notice] = (await page(communityId, "owner")).items;
    if (!notice?.notice) throw new Error("Missing notice");
    const target = base(communityId) + `/messages/${notice.id}`;
    const json = (value: object) => ({ headers: { "idempotency-key": randomUUID() }, json: value });
    for (const person of ["owner", "alice", "bob"] as const) {
      const as = { cookie: cookie(person) };
      expect((await app.request(target, { ...as, method: "PATCH", json: { body: "Edit", expectedVersion: 1, operationKey: randomUUID() } })).status).toBe(404);
      expect((await app.request(target, { ...as, method: "DELETE", json: { expectedVersion: 1, operationKey: randomUUID(), reason: "No" } })).status).toBe(404);
      expect((await app.request(target + "/reactions", { ...as, method: "PUT", json: { emoji: "like", active: true, operationKey: randomUUID() } })).status).toBe(404);
      expect((await app.request(target + "/pin", { ...as, method: "PUT", json: { pinned: true, operationKey: randomUUID() } })).status).toBe(404);
    }
    expect((await app.request(base(communityId) + "/messages", { cookie: cookie("bob"), ...json({ body: "Quoting", quoteMessageId: notice.id }) })).status).toBe(404);
    expect((await app.request(target + "/report-preview", { cookie: cookie("bob") })).status).toBe(404);
    expect((await app.request(target + "/reports", { cookie: cookie("bob"), ...json({ expectedMessageVersion: 1 }) })).status).toBe(404);
    // The same id is unknown through another community's feed, and the other community's notice is unknown here.
    const foreign = (await page(otherId, "outsider")).items[0];
    if (!foreign) throw new Error("Missing foreign notice");
    expect((await app.request(base(otherId) + `/messages/${notice.id}/reactions`, { cookie: cookie("outsider"), method: "PUT", json: { emoji: "like", active: true, operationKey: randomUUID() } })).status).toBe(404);
    expect((await app.request(base(communityId) + `/messages?around=${foreign.id}`, { cookie: cookie("owner") })).status).toBe(404);
    expect((await app.request(base(communityId) + "/messages", { cookie: cookie("outsider") })).status).toBe(404);
    for (const text of [await pageText(communityId, "owner"), JSON.stringify(await changes(communityId, "owner", 0))]) {
      expect(text).not.toContain("Hidden walk");
      expect(text).not.toContain("Alice elsewhere");
    }
    expect((await page(otherId, "outsider")).items.map(({ notice: item }) => item?.kind)).toEqual(["meetup-attendance"]);
    // Nothing above changed the notice.
    expect(app.db.select({ version: chatMessage.version, removedAt: chatMessage.removedAt }).from(chatMessage).where(eq(chatMessage.id, notice.id)).get()).toEqual({ version: 1, removedAt: null });
  } finally {
    await app.close();
  }
});

it("lets a member who joined under after-join history see their own join notice but nothing earlier", heavy, async () => {
  const { app, cookie, base, createCommunity, join, page, unread } = await openScenario();
  try {
    const communityId = await createCommunity("Fresh start");
    expect((await app.request(`/api/communities/${communityId}/settings/chat-history`, {
      method: "PATCH", cookie: cookie("owner"), json: { chatHistory: "after-join", expectedChatHistory: "all" },
    })).status).toBe(200);
    expect((await app.request(base(communityId) + "/messages", { cookie: cookie("owner"), headers: { "idempotency-key": randomUUID() }, json: { body: "Before you came" } })).status).toBe(201);
    await join(communityId, "newcomer", "Newcomer");
    expect((await page(communityId, "newcomer")).items.map(({ sequence, notice }) => [sequence, notice?.kind])).toEqual([[2, "member-joined"]]);
    expect((await page(communityId, "owner")).items.map(({ notice }) => notice?.kind ?? "message")).toEqual(["message", "member-joined"]);
    expect(await unread(communityId, "newcomer")).toEqual({ announcements: 0, community: 0 });
  } finally {
    await app.close();
  }
});

it("wakes a live Community Chat stream when a join notice and a published attendance notice land, but not Announcements", heavy, async () => {
  const { app, cookie, base, createCommunity, addMember, createMeetup, join, rsvp } = await openScenario();
  try {
    const communityId = await createCommunity("Live notices");
    addMember(communityId, "alice", "Alice");
    const open = async (feed: ChatFeed) => {
      const stream = await app.request(base(communityId, feed) + "/events", { cookie: cookie("owner") });
      expect(stream.status).toBe(200);
      const reader = stream.body?.getReader();
      if (!reader) throw new Error("Expected SSE response body");
      expect(new TextDecoder().decode((await reader.read()).value)).toContain("event: wakeup");
      return reader;
    };
    const next = async (reader: Awaited<ReturnType<typeof open>>) => new TextDecoder().decode((await Promise.race([
      reader.read(), new Promise<never>((_resolve, reject) => setTimeout(() => reject(new Error("No wakeup")), 2_000)),
    ])).value);
    const community = await open("community");
    const announcements = await open("announcements");
    await join(communityId, "newcomer", "Newcomer");
    expect(await next(community)).toContain('"head":1');
    const meetupId = await createMeetup(communityId);
    await rsvp(communityId, meetupId, "alice", "yes");
    expect(app.publishDueAttendance(later())).toBe(1);
    expect(await next(community)).toContain('"head":2');
    await community.cancel();
    // Announcements saw nothing: its stream is still waiting.
    await expect(next(announcements)).rejects.toThrow("No wakeup");
    await announcements.cancel();
  } finally {
    await app.close();
  }
});

async function changeMeetup(
  scenario: Awaited<ReturnType<typeof openScenario>>, communityId: string, meetupId: string, action: "reschedule" | "cancel",
) {
  const { app, cookie } = scenario;
  const url = `/api/communities/${communityId}/meetups/${meetupId}`;
  const current = meetupDetailSchema.parse(await (await app.request(url, { cookie: cookie("owner") })).json());
  const response = action === "cancel"
    ? await app.request(url + "/cancel", { cookie: cookie("owner"), headers: { "idempotency-key": randomUUID() }, json: { expectedVersion: current.version } })
    : await app.request(url, {
      method: "PATCH", cookie: cookie("owner"), headers: { "idempotency-key": randomUUID() },
      json: { ...schedule, localStart: "2040-01-16T15:00", expectedVersion: current.version },
    });
  expect(response.status).toBe(200);
}

it.each(["reschedule", "cancel"] as const)("removes published and pending attendance notices when the Meetup is %sd", heavy, async (action) => {
  const scenario = await openScenario();
  const { app, createCommunity, addMember, createMeetup, rsvp, changes, notices } = scenario;
  try {
    const communityId = await createCommunity("Ended plans");
    addMember(communityId, "alice", "Alice");
    addMember(communityId, "bob", "Bob");
    const meetupId = await createMeetup(communityId);
    const otherMeetupId = await createMeetup(communityId, "owner", "Other walk");
    await rsvp(communityId, meetupId, "alice", "yes");
    await rsvp(communityId, otherMeetupId, "alice", "yes");
    app.publishDueAttendance(later());
    // Bob's Yes is still inside its delay when the plan changes.
    await rsvp(communityId, meetupId, "bob", "yes");
    expect(await notices(communityId)).toHaveLength(2);
    const cursor = (await changes(communityId, "owner", 0)).capturedCursor;

    await changeMeetup(scenario, communityId, meetupId, action);
    const caught = (await changes(communityId, "owner", cursor)).changes;
    expect(caught.filter(({ kind }) => kind === "removed").map(({ message }) => message.notice?.kind)).toEqual(["meetup-attendance"]);
    // The other Meetup's notice stays, and only that one is listed.
    expect((await notices(communityId)).map(({ notice }) => notice?.kind === "meetup-attendance" ? notice.meetup.title : null)).toEqual(["Other walk"]);
    // Bob's pending notice never posts.
    expect(app.db.select({ due: meetupRsvp.chatNoticeDueAt }).from(meetupRsvp).all().every(({ due }) => due === null)).toBe(true);
    expect(app.publishDueAttendance(later())).toBe(0);
    expect(await notices(communityId)).toHaveLength(1);

    if (action === "reschedule") {
      // Members answer again for the new time and get notices through the normal path.
      await rsvp(communityId, meetupId, "alice", "yes");
      expect(app.publishDueAttendance(later())).toBe(1);
      expect(await notices(communityId)).toHaveLength(2);
    }
  } finally {
    await app.close();
  }
});

it("keeps published and pending attendance notices for a Yes that carries over, and withdraws the others", heavy, async () => {
  const { app, cookie, createCommunity, addMember, createMeetup, rsvp, changes, notices } = await openScenario();
  try {
    const communityId = await createCommunity("Moved plans");
    for (const person of ["alice", "bob", "carol", "dave"] as const) addMember(communityId, person, person);
    // Sunday evening covers the Meetup's new time for Alice and Bob only.
    for (const person of ["alice", "bob"] as const) {
      expect((await app.request("/api/account/usual-times", {
        method: "PUT", cookie: cookie(person), json: { slots: [{ day: "sun", part: "evening" }], timeZone: "UTC" },
      })).status).toBe(200);
    }
    const meetupId = await createMeetup(communityId);
    await rsvp(communityId, meetupId, "alice", "yes");
    await rsvp(communityId, meetupId, "carol", "yes");
    expect(app.publishDueAttendance(later())).toBe(1);
    await rsvp(communityId, meetupId, "bob", "yes");
    await rsvp(communityId, meetupId, "dave", "yes");
    const cursor = (await changes(communityId, "owner", 0)).capturedCursor;
    const arm = vi.spyOn(app.attendanceNotices(), "arm");

    const moved = await app.request(`/api/communities/${communityId}/meetups/${meetupId}`, {
      method: "PATCH", cookie: cookie("owner"), headers: { "idempotency-key": randomUUID() },
      json: { ...schedule, localStart: "2040-01-15T16:00", expectedVersion: 1 },
    });
    expect(moved.status).toBe(200);
    expect(arm).toHaveBeenCalledOnce();
    const names = async () => (await notices(communityId)).map(({ author }) => author?.displayName);
    expect((await changes(communityId, "owner", cursor)).changes.filter(({ kind }) => kind === "removed")).toHaveLength(1);
    expect(await names()).toEqual(["alice"]);
    // Bob's pending notice posts on time. Dave's never does.
    expect(app.publishDueAttendance(later())).toBe(1);
    expect(await names()).toEqual(["alice", "bob"]);
    expect(app.publishDueAttendance(later())).toBe(0);
  } finally {
    await app.close();
  }
});

it("posts a notice only when the answer moves into Yes, not when a saved Yes is saved again", heavy, async () => {
  const { app, createCommunity, addMember, createMeetup, rsvp, notices } = await openScenario();
  try {
    const communityId = await createCommunity("Resaves");
    const aliceId = addMember(communityId, "alice", "Alice");
    const meetupId = await createMeetup(communityId);
    // A Yes saved before notices existed has no due time and no notice.
    app.db.insert(meetupRsvp).values({
      communityId, meetupId, memberId: aliceId, proposalRevision: 1, answer: "yes", participationMode: "in-person", version: 1,
    }).run();
    await rsvp(communityId, meetupId, "alice", "yes");
    expect(app.db.select({ due: meetupRsvp.chatNoticeDueAt }).from(meetupRsvp).all()).toEqual([{ due: null }]);
    expect(app.publishDueAttendance(later())).toBe(0);
    expect(await notices(communityId)).toEqual([]);
    // Moving out of Yes and back in is a new Yes.
    await rsvp(communityId, meetupId, "alice", "maybe");
    await rsvp(communityId, meetupId, "alice", "yes");
    expect(app.publishDueAttendance(later())).toBe(1);
    expect(await notices(communityId)).toHaveLength(1);
  } finally {
    await app.close();
  }
});

it("never lets a scheduling failure escape, and retries", async () => {
  const app = await openTestApp();
  const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
  try {
    const select = vi.spyOn(app.db, "select").mockImplementationOnce(() => { throw new Error("database unavailable"); });
    expect(() => app.attendanceNotices().arm()).not.toThrow();
    expect(log).toHaveBeenCalledWith("A Folkstead scheduled post could not be scheduled.");
    select.mockRestore();
  } finally {
    log.mockRestore();
    await app.close();
  }
});

async function setNotice(app: Awaited<ReturnType<typeof openScenario>>["app"], cookie: string, communityId: string, id: "join-notices" | "attendance-notices", mode: "on" | "off") {
  const response = await app.request(`/api/communities/${communityId}/features/${id}`, {
    method: "PATCH", cookie, json: { mode, expectedMode: mode === "on" ? "off" : "on" },
  });
  expect(response.status).toBe(200);
}

it("posts no join notice while join notices are off, in that community only, and posts again once they are back on", heavy, async () => {
  const { app, cookie, createCommunity, join, notices } = await openScenario();
  try {
    const quiet = await createCommunity("Quiet joins");
    const loud = await createCommunity("Loud joins");
    await setNotice(app, cookie("owner"), quiet, "join-notices", "off");

    await join(quiet, "alice", "Alice");
    await join(loud, "bob", "Bob");
    expect(await notices(quiet)).toEqual([]);
    expect((await notices(loud)).map(({ author }) => author?.displayName)).toEqual(["Bob"]);
    // Alice is a full member; only the notice is missing.
    expect(app.db.select({ id: membership.id }).from(membership).where(eq(membership.communityId, quiet)).all()).toHaveLength(2);

    await setNotice(app, cookie("owner"), quiet, "join-notices", "on");
    await join(quiet, "carol", "Carol");
    expect((await notices(quiet)).map(({ author }) => author?.displayName)).toEqual(["Carol"]);
  } finally {
    await app.close();
  }
});

it("hides join notices already posted while join notices are off, and shows them again once they are back on", heavy, async () => {
  const { app, cookie, createCommunity, join, notices, page, changes } = await openScenario();
  try {
    const communityId = await createCommunity("Hidden joins");
    await join(communityId, "alice", "Alice");
    const [posted] = await notices(communityId);
    expect(posted?.notice).toMatchObject({ kind: "member-joined" });
    await setNotice(app, cookie("owner"), communityId, "join-notices", "off");
    expect(await notices(communityId)).toEqual([]);
    expect((await changes(communityId, "owner", 0)).changes).toEqual([]);
    // A message after it keeps its sequence, so nothing else moves.
    const sent = await app.request(`/api/communities/${communityId}/chat/community/messages`, { cookie: cookie("alice"), headers: { "idempotency-key": randomUUID() }, json: { body: "Hello" } });
    expect(sent.status).toBe(201);
    expect((await page(communityId, "owner")).items.map(({ sequence }) => sequence)).toEqual([2]);
    await setNotice(app, cookie("owner"), communityId, "join-notices", "on");
    expect((await notices(communityId)).map(({ id }) => id)).toEqual([posted?.id]);
  } finally {
    await app.close();
  }
});

it("settles a Yes without posting when attendance notices are turned off before its delay ends, and hides notices already posted until they are back on", heavy, async () => {
  const { app, cookie, createCommunity, addMember, createMeetup, rsvp, notices } = await openScenario();
  try {
    const communityId = await createCommunity("Attendance off");
    addMember(communityId, "alice", "Alice");
    addMember(communityId, "bob", "Bob");
    const meetupId = await createMeetup(communityId);
    await rsvp(communityId, meetupId, "alice", "yes");
    app.publishDueAttendance(later());
    expect(await notices(communityId)).toHaveLength(1);

    await rsvp(communityId, meetupId, "bob", "yes");
    expect(app.db.select({ due: meetupRsvp.chatNoticeDueAt }).from(meetupRsvp).all().filter(({ due }) => due !== null)).toHaveLength(1);
    await setNotice(app, cookie("owner"), communityId, "attendance-notices", "off");

    expect(app.publishDueAttendance(later())).toBe(0);
    expect(app.db.select({ due: meetupRsvp.chatNoticeDueAt }).from(meetupRsvp).all().every(({ due }) => due === null)).toBe(true);
    // Alice's earlier notice is hidden while off; Bob's is not posted later when the switch comes back on.
    expect(await notices(communityId)).toEqual([]);
    await setNotice(app, cookie("owner"), communityId, "attendance-notices", "on");
    expect(app.publishDueAttendance(later())).toBe(0);
    expect((await notices(communityId)).map(({ author }) => author?.displayName)).toEqual(["Alice"]);

    // While off, a notice that is still live is removed when its Yes ends, and stays removed; a new Yes posts nothing.
    await setNotice(app, cookie("owner"), communityId, "attendance-notices", "off");
    await rsvp(communityId, meetupId, "alice", "no");
    await rsvp(communityId, meetupId, "bob", "no");
    await rsvp(communityId, meetupId, "bob", "yes");
    expect(app.publishDueAttendance(later())).toBe(0);
    await setNotice(app, cookie("owner"), communityId, "attendance-notices", "on");
    expect(await notices(communityId)).toEqual([]);
  } finally {
    await app.close();
  }
});

it("keeps posting to a community whose neighbour turned attendance notices off", heavy, async () => {
  const { app, cookie, createCommunity, addMember, createMeetup, rsvp, notices } = await openScenario();
  try {
    const off = await createCommunity("Neighbour off");
    const on = await createCommunity("Neighbour on", "alice");
    addMember(off, "bob", "Bob");
    addMember(on, "carol", "Carol");
    await setNotice(app, cookie("owner"), off, "attendance-notices", "off");
    await rsvp(off, await createMeetup(off), "bob", "yes");
    await rsvp(on, await createMeetup(on, "alice"), "carol", "yes");
    expect(app.publishDueAttendance(later())).toBe(1);
    expect(await notices(off)).toEqual([]);
    expect((await notices(on, "alice")).map(({ author }) => author?.displayName)).toEqual(["Carol"]);
  } finally {
    await app.close();
  }
});

it("settles a Yes that came due while the API was down without posting when the switch is off", heavy, async () => {
  const { app, cookie, createCommunity, addMember, createMeetup, rsvp, notices } = await openScenario();
  try {
    const communityId = await createCommunity("Off at startup");
    addMember(communityId, "erin", "Erin");
    await rsvp(communityId, await createMeetup(communityId), "erin", "yes");
    await setNotice(app, cookie("owner"), communityId, "attendance-notices", "off");
    app.db.update(meetupRsvp).set({ chatNoticeDueAt: new Date(Date.now() - 1_000) }).run();
    await app.restart();
    expect(await notices(communityId)).toEqual([]);
    expect(app.db.select({ due: meetupRsvp.chatNoticeDueAt }).from(meetupRsvp).all()).toEqual([{ due: null }]);
  } finally {
    await app.close();
  }
});

it("treats a notice that its unique index already holds as posted, and publishing twice posts once", heavy, async () => {
  const { app, createCommunity, addMember, createMeetup, rsvp, notices } = await openScenario();
  try {
    const communityId = await createCommunity("Twice");
    const aliceId = addMember(communityId, "alice", "Alice");
    const meetupId = await createMeetup(communityId);
    await rsvp(communityId, meetupId, "alice", "yes");
    expect(app.publishDueScheduledPosts(later())).toBe(1);
    expect(app.publishDueScheduledPosts(later())).toBe(0);
    expect(await notices(communityId)).toHaveLength(1);

    const now = new Date();
    const results = app.db.transaction((tx) => [
      recordAttendance(tx, communityId, aliceId, meetupId, true, now),
      recordMemberJoined(tx, communityId, aliceId, now),
      recordMemberJoined(tx, communityId, aliceId, now),
    ], { behavior: "immediate" });
    expect(results.map((row) => row !== undefined)).toEqual([false, true, false]);
    expect((await notices(communityId)).map(({ notice }) => notice?.kind)).toEqual(["meetup-attendance", "member-joined"]);
  } finally {
    await app.close();
  }
});

it("keeps publishing the other sources when one scheduled post source fails, then reports the failure", heavy, async () => {
  const { app, createCommunity, addMember, createMeetup, rsvp, notices } = await openScenario();
  try {
    const communityId = await createCommunity("Failing source");
    addMember(communityId, "alice", "Alice");
    await rsvp(communityId, await createMeetup(communityId), "alice", "yes");
    app.scheduledPosts().register({ name: "failing", nextDueAt: () => undefined, publishDue: () => { throw new Error("source unavailable"); } });
    expect(() => app.publishDueScheduledPosts(later())).toThrow(AggregateError);
    expect(await notices(communityId)).toHaveLength(1);
  } finally {
    await app.close();
  }
});
