import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { chatPinsPageSchema, chatSearchPageSchema, chatUnreadSummarySchema } from "#chat/contracts";
import { chatChangesSchema, chatMessageSchema, chatPageSchema } from "../../../../libs/contracts/src/chat.js";
import type { ChatMessage } from "../../../../libs/contracts/src/chat.js";
import { communitiesDashboardSchema } from "#communities/contracts";
import { chatHistorySettingSchema, communitySchema } from "../../../../libs/contracts/src/community.js";
import { invitationPreviewSchema } from "#invitations/contracts";
import { meetupWriteResultSchema } from "../../../../libs/contracts/src/meetup.js";
import { chatReadPosition } from "../db/schema.js";
import { openTestApp } from "../testing/test-app.js";
import { membership, user } from "#platform/api/schema";
import type { TestApp } from "../testing/test-app.js";
import { mailedLink } from "#platform/api-testing";

const emails = { owner: "history-owner@example.test", early: "history-early@example.test", late: "history-late@example.test", later: "history-later@example.test", other: "history-other@example.test" };
let app: TestApp;
let owner: string;
let early: string;
let late: string;
let later: string;
let other: string;
let communityId: string;
let otherCommunityId: string;

const base = (feed = "community", id = communityId) => `/api/communities/${id}/chat/${feed}`;
const settingPath = (id = communityId) => `/api/communities/${id}/settings/chat-history`;
const setHistory = (chatHistory: string, expectedChatHistory: string, cookie = owner, id = communityId) =>
  app.request(settingPath(id), { method: "PATCH", cookie, json: { chatHistory, expectedChatHistory } });

async function createCommunity(name: string, cookie: string) {
  const response = await app.request("/api/communities", {
    cookie, headers: { "idempotency-key": randomUUID() },
    json: { name, purpose: "Talk together", guidelines: "Be kind.", theme: "grove", displayName: "Owner" },
  });
  expect(response.status).toBe(201);
  return communitySchema.parse(await response.json()).id;
}

async function invite(id: string, email: string, cookie = owner) {
  expect((await app.request(`/api/communities/${id}/invitations`, { cookie, json: { email } })).status).toBe(201);
  const mail = app.inbox.messages.findLast((item) => item.to === email);
  const token = mail ? mailedLink(mail.text).pathname.split("/").at(-1) : undefined;
  if (!token) throw new Error("Missing invitation token");
  return token;
}

const accept = (token: string, cookie: string, displayName: string) => app.request(`/api/invitations/${token}/accept`, {
  cookie, json: { displayName, guidelinesAccepted: true, guidelines: "Be kind." },
});

function membershipId(email: string, id = communityId) {
  const account = app.db.select().from(user).where(eq(user.email, email)).get();
  const row = account ? app.db.select().from(membership).where(and(eq(membership.communityId, id), eq(membership.accountId, account.id))).get() : undefined;
  if (!row) throw new Error("Missing membership for " + email);
  return row.id;
}

async function post(body: string, cookie: string, feed = "community", quoteMessageId?: string): Promise<ChatMessage> {
  const response = await app.request(base(feed) + "/messages", {
    cookie, headers: { "idempotency-key": randomUUID() }, json: { body, ...(quoteMessageId ? { quoteMessageId } : {}) },
  });
  expect(response.status).toBe(201);
  return chatMessageSchema.parse(await response.json());
}

const get = (path: string, cookie: string) => app.request(path, { cookie });
// Joining adds activity notices to Community Chat. These history cases are about messages, so the helpers set notices
// aside; chat-notices.spec.ts covers the notices themselves.
const withoutNotices = (page: ReturnType<typeof chatPageSchema.parse>) => ({ ...page, items: page.items.filter(({ notice }) => !notice) });
const timeline = async (cookie: string, feed = "community", query = "") => {
  const response = await get(base(feed) + "/messages" + query, cookie);
  expect(response.status).toBe(200);
  return withoutNotices(chatPageSchema.parse(await response.json()));
};
const changes = async (cookie: string, feed = "community", after = 0) => {
  const response = await get(base(feed) + `/changes?after=${after}`, cookie);
  expect(response.status).toBe(200);
  const caught = chatChangesSchema.parse(await response.json());
  return { ...caught, changes: caught.changes.filter(({ message }) => !message.notice) };
};
const search = async (cookie: string, q: string) => chatSearchPageSchema.parse(await (await get(`/api/communities/${communityId}/chat/search?q=${encodeURIComponent(q)}`, cookie)).json());
const pins = async (cookie: string, feed = "community") => chatPinsPageSchema.parse(await (await get(base(feed) + "/pins", cookie)).json());
const unread = async (cookie: string) => chatUnreadSummarySchema.parse(await (await get(`/api/communities/${communityId}/chat/unread`, cookie)).json());
const dashboard = async (cookie: string, feed: "chat" | "announcements") => {
  const page = communitiesDashboardSchema.parse(await (await get("/api/me/communities/dashboard", cookie)).json());
  return feed === "chat" ? page.unreadCommunityChat : page.unreadAnnouncements;
};
const ids = (items: Array<{ id: string }>) => items.map(({ id }) => id);

const write = (path: string, cookie: string, json: object, method = "POST") =>
  app.request(path, { cookie, method, headers: { "idempotency-key": randomUUID() }, json });
const mutate = (path: string, cookie: string, json: object, method: string) => app.request(path, { cookie, method, json: { operationKey: randomUUID(), ...json } });

let oldBeforeEarly: ChatMessage;
let oldOwner: ChatMessage;
let oldEarly: ChatMessage;
let oldAnnouncement: ChatMessage;
let oldMeetup: ChatMessage;
let meetupId: string;
let communityTail = 0;
let joinedAt = { community: 0, announcements: 0 };
const schedule = {
  title: "Coffee meetup", description: "Details stay on the Meetup page",
  localStart: "2040-01-15T15:00", planningZone: "America/New_York", utcOffsetMinutes: -300,
  durationMinutes: 60, mode: "in-person", location: "Community room",
};

beforeAll(async () => {
  app = await openTestApp();
  for (const email of Object.values(emails)) await app.register(email);
  owner = await app.signIn(emails.owner);
  early = await app.signIn(emails.early);
  late = await app.signIn(emails.late);
  later = await app.signIn(emails.later);
  other = await app.signIn(emails.other);
  communityId = await createCommunity("History community", owner);
  otherCommunityId = await createCommunity("Other history community", other);
});

afterAll(async () => app?.close());

it("keeps full history by default for existing and early members and records no boundary for them", async () => {
  expect(chatHistorySettingSchema.parse(await (await get(settingPath(), owner)).json())).toEqual({ chatHistory: "all" });
  oldBeforeEarly = await post("Zebra from before the early member joined", owner);
  const token = await invite(communityId, emails.early);
  expect(invitationPreviewSchema.parse(await (await get("/api/invitations/" + token, early)).json()).chatHistory).toBe("all");
  expect((await accept(token, early, "Early")).status).toBe(201);
  oldOwner = await post("Zebra owner message", owner);
  oldEarly = await post("Zebra early reply", early, "community", oldOwner.id);
  oldAnnouncement = await post("Zebra announcement", owner, "announcements");
  const meetup = meetupWriteResultSchema.parse(await (await write(`/api/communities/${communityId}/meetups`, owner, schedule)).json());
  meetupId = meetup.id;
  oldMeetup = chatMessageSchema.parse(await (await write(base() + "/messages", owner, { meetupId })).json());
  expect(oldMeetup.meetup).toMatchObject({ available: true, id: meetupId });
  await app.request(base() + `/messages/${oldOwner.id}/reactions`, { cookie: early, method: "PUT", json: { emoji: "like", active: true, operationKey: randomUUID() } });
  expect((await mutate(base() + `/messages/${oldOwner.id}/pin`, owner, { pinned: true }, "PUT")).status).toBe(200);
  const everything = await timeline(early);
  expect(ids(everything.items)).toEqual([oldBeforeEarly.id, oldOwner.id, oldEarly.id, oldMeetup.id]);
  expect(app.db.select().from(chatReadPosition).where(eq(chatReadPosition.memberId, membershipId(emails.early))).all()
    .map((row) => row.historyFloor)).toEqual([null, null]);
  expect((await search(early, "zebra")).items).toHaveLength(4);
});

it("lets only owners read and change the setting, rejects stale writes, and keeps communities independent", async () => {
  expect((await get(settingPath(), early)).status).toBe(404);
  expect((await get(settingPath(), late)).status).toBe(404);
  expect((await get(settingPath(otherCommunityId), owner)).status).toBe(404);
  expect((await setHistory("after-join", "all", early)).status).toBe(404);
  expect((await setHistory("after-join", "all", owner, otherCommunityId)).status).toBe(404);
  expect((await setHistory("nobody", "all")).status).toBe(400);
  expect((await app.request(settingPath(), { method: "PATCH", cookie: owner, json: { chatHistory: "after-join" } })).status).toBe(400);
  const stale = await setHistory("after-join", "after-join");
  expect(stale.status).toBe(409);
  expect(await stale.json()).toHaveProperty("code", "COMMUNITY_SETTINGS_CONFLICT");
  expect(chatHistorySettingSchema.parse(await (await setHistory("all", "all")).json())).toEqual({ chatHistory: "all" });
  expect(chatHistorySettingSchema.parse(await (await setHistory("after-join", "all")).json())).toEqual({ chatHistory: "after-join" });
  expect((await setHistory("all", "all")).status).toBe(409);
  expect(chatHistorySettingSchema.parse(await (await get(settingPath(), owner)).json())).toEqual({ chatHistory: "after-join" });
  expect(chatHistorySettingSchema.parse(await (await get(settingPath(otherCommunityId), other)).json())).toEqual({ chatHistory: "all" });
});

it("captures the boundary when a member joins under the after-join rule", async () => {
  const token = await invite(communityId, emails.late);
  expect(invitationPreviewSchema.parse(await (await get("/api/invitations/" + token, late)).json()).chatHistory).toBe("after-join");
  const early0 = await timeline(early);
  communityTail = early0.feedHead;
  expect((await accept(token, late, "Late")).status).toBe(201);
  const rows = app.db.select().from(chatReadPosition).where(eq(chatReadPosition.memberId, membershipId(emails.late))).all();
  expect(rows.find((row) => row.feed === "community")).toMatchObject({ sequence: early0.feedHead, historyFloor: early0.feedHead });
  expect(rows.find((row) => row.feed === "announcements")?.historyFloor).toBe(1);

  // Changes to messages the new member cannot see must not reach them.
  joinedAt = { community: (await changes(late)).capturedCursor, announcements: (await changes(late, "announcements")).capturedCursor };
  expect((await mutate(base() + `/messages/${oldOwner.id}`, owner, { body: "Zebra owner message edited", expectedVersion: 1 }, "PATCH")).status).toBe(200);
  expect((await mutate(base() + `/messages/${oldOwner.id}/reactions`, early, { emoji: "love", active: true }, "PUT")).status).toBe(200);
  expect((await mutate(base() + `/messages/${oldOwner.id}/pin`, owner, { pinned: false }, "PUT")).status).toBe(200);
  expect((await mutate(base() + `/messages/${oldOwner.id}/pin`, owner, { pinned: true }, "PUT")).status).toBe(200);
  expect((await write(`/api/communities/${communityId}/meetups/${meetupId}`, owner, { ...schedule, title: "Late coffee", expectedVersion: 1 }, "PATCH")).status).toBe(200);
  expect((await mutate(base() + `/messages/${oldEarly.id}`, owner, { expectedVersion: 1, reason: "Off topic" }, "DELETE")).status).toBe(200);
  expect((await mutate(base("announcements") + `/messages/${oldAnnouncement.id}`, owner, { body: "Zebra announcement edited", expectedVersion: 1 }, "PATCH")).status).toBe(200);
  expect((await changes(early, "community", joinedAt.community)).changes.length).toBeGreaterThanOrEqual(6);

});

it("serves the restricted member empty timelines and ends older paging at the boundary in both feeds", async () => {
  for (const feed of ["community", "announcements"]) {
    expect(await timeline(late, feed)).toMatchObject({ items: [], hasOlder: false, hasNewer: false, unreadCount: 0, firstUnreadSequence: null });
  }
  expect(await timeline(late, "community", `?beforeSequence=${communityTail + 1}`)).toMatchObject({ items: [], hasOlder: false });
  expect(await timeline(late, "community", "?afterSequence=0")).toMatchObject({ items: [] });
});

it("treats a link to an earlier message like a missing message", async () => {
  const hidden = await get(base() + `/messages?around=${oldOwner.id}`, late);
  const missing = await get(base() + `/messages?around=${randomUUID()}`, late);
  expect(hidden.status).toBe(404);
  expect(await hidden.json()).toEqual(await missing.json());
  expect((await get(base("announcements") + `/messages?around=${oldAnnouncement.id}`, late)).status).toBe(404);
  expect((await get(base() + `/messages?around=${oldOwner.id}`, early)).status).toBe(200);
});

it("emits no catch-up for edits, removals, reactions, pins, or shares of earlier messages", async () => {
  for (const [feed, after] of [["community", joinedAt.community], ["announcements", joinedAt.announcements], ["community", 0], ["announcements", 0]] as const) {
    const caught = await changes(late, feed, after);
    expect(caught.changes).toEqual([]);
    expect(caught.hasMore).toBe(false);
  }
});

it("keeps earlier messages out of search and pins for the restricted member only", async () => {
  expect((await search(late, "zebra")).items).toEqual([]);
  expect((await search(late, "coffee")).items).toEqual([]);
  expect((await pins(late)).items).toEqual([]);
  expect((await pins(early)).items.map(({ id }) => id)).toEqual([oldOwner.id]);
});

it("does not count earlier messages as unread on Chat, Home, or the Communities Dashboard", async () => {
  expect(await unread(late)).toEqual({ community: 0, announcements: 0 });
  expect(await dashboard(late, "chat")).toEqual([]);
  expect(await dashboard(late, "announcements")).toEqual([]);
  expect(await dashboard(early, "announcements")).toHaveLength(1);
  // Even a stored read position below the boundary cannot make hidden messages unread.
  const positions = eq(chatReadPosition.memberId, membershipId(emails.late));
  app.db.update(chatReadPosition).set({ sequence: 0 }).where(positions).run();
  try {
    expect(await unread(late)).toEqual({ community: 0, announcements: 0 });
    expect(await dashboard(late, "chat")).toEqual([]);
    expect(await dashboard(late, "announcements")).toEqual([]);
    expect(await timeline(late)).toMatchObject({ items: [], unreadCount: 0, firstUnreadSequence: null });
  } finally {
    app.db.update(chatReadPosition).set({ sequence: sql`${chatReadPosition.historyFloor}` }).where(positions).run();
  }
});

it("rejects reactions, pins, edits, removals, and quotes that target a hidden message exactly like a missing one", async () => {
  const body = { emoji: "like", active: true };
  const react = (target: string) => mutate(base() + `/messages/${target}/reactions`, late, body, "PUT");
  const hidden = await react(oldOwner.id);
  const missing = await react(randomUUID());
  expect(hidden.status).toBe(404);
  expect(await hidden.json()).toEqual(await missing.json());
  expect((await mutate(base() + `/messages/${oldOwner.id}`, late, { body: "x", expectedVersion: 2 }, "PATCH")).status).toBe(404);
  expect((await mutate(base() + `/messages/${oldOwner.id}`, late, { expectedVersion: 2 }, "DELETE")).status).toBe(404);
  const quote = (target: string) => app.request(base() + "/messages", {
    cookie: late, headers: { "idempotency-key": randomUUID() }, json: { body: "Replying", quoteMessageId: target },
  });
  const hiddenQuote = await quote(oldOwner.id);
  const missingQuote = await quote(randomUUID());
  expect(hiddenQuote.status).toBe(404);
  expect(await hiddenQuote.json()).toEqual(await missingQuote.json());
  // Earlier members and the original reactions are untouched by the rejected attempts.
  const stillThere = await timeline(early, "community", `?around=${oldOwner.id}`);
  expect(stillThere.items.find(({ id }) => id === oldOwner.id)?.reactions).toEqual(expect.arrayContaining([expect.objectContaining({ emoji: "like", count: 1 })]));
});

it("shows the new member only messages sent after joining, with hidden quotes unavailable and honest unread counts", async () => {
  const fresh = await post("Fresh message", owner);
  const replyToHidden = await post("Fresh reply to the old one", early, "community", oldOwner.id);
  const freshAnnouncement = await post("Fresh announcement", owner, "announcements");
  const ownReply = await post("My reply", late, "community", fresh.id);

  const page = await timeline(late);
  expect(ids(page.items)).toEqual([fresh.id, replyToHidden.id, ownReply.id]);
  expect(page.hasOlder).toBe(false);
  expect(page.unreadCount).toBe(2);
  expect(page.firstUnreadSequence).toBe(fresh.sequence);
  expect(page.items[1]?.quote).toEqual({ messageId: oldOwner.id, version: 1, body: null, edited: false, unavailable: true });
  expect(JSON.stringify(page)).not.toContain("Zebra");
  const visibleQuote = page.items[2]?.quote;
  expect(visibleQuote).toMatchObject({ messageId: fresh.id, body: "Fresh message", unavailable: false });
  expect(ids((await timeline(late, "announcements")).items)).toEqual([freshAnnouncement.id]);
  const around = await timeline(late, "community", `?around=${replyToHidden.id}`);
  expect(ids(around.items)).toEqual([fresh.id, replyToHidden.id, ownReply.id]);
  expect(await timeline(late, "community", `?beforeSequence=${fresh.sequence}`)).toMatchObject({ items: [], hasOlder: false });
  expect(await unread(late)).toEqual({ community: 2, announcements: 1 });
  expect((await dashboard(late, "chat")).map(({ communityName }) => communityName)).toEqual(["History community"]);
  expect(await dashboard(late, "announcements")).toHaveLength(1);
  expect(ids((await search(late, "fresh")).items).sort()).toEqual([fresh.id, replyToHidden.id, freshAnnouncement.id].sort());
  expect((await changes(late)).changes.map(({ message }) => message.id)).toEqual([fresh.id, replyToHidden.id, ownReply.id]);

  // The earlier member is unaffected by the boundary and still sees the old messages.
  const earlyView = await timeline(early);
  expect(ids(earlyView.items).slice(0, 2)).toEqual([oldBeforeEarly.id, oldOwner.id]);
  expect(earlyView.items.find(({ id }) => id === replyToHidden.id)?.quote).toMatchObject({ unavailable: false, body: "Zebra owner message edited" });
  expect((await search(early, "zebra")).items.length).toBeGreaterThan(0);

  // Reading to the end only moves the member's own position.
  expect((await app.request(base() + "/read", { cookie: late, method: "PUT", json: { sequence: ownReply.sequence } })).status).toBe(200);
  expect(await unread(late)).toEqual({ community: 0, announcements: 1 });

  // Reactions and quotes on visible messages work as usual.
  expect((await mutate(base() + `/messages/${fresh.id}/reactions`, late, { emoji: "like", active: true }, "PUT")).status).toBe(200);
  const live = await changes(late, "community", 0);
  expect(live.changes.some(({ kind, message }) => kind === "reaction-updated" && message.id === fresh.id)).toBe(true);
});

it("keeps the rule a member joined under when the setting changes, and on suspend and restore", async () => {
  expect((await setHistory("all", "after-join")).status).toBe(200);
  const widened = await timeline(late);
  expect(widened.items.every(({ body }) => !body?.includes("Zebra"))).toBe(true);
  expect(widened.items).toHaveLength(3);
  expect((await search(late, "zebra")).items).toEqual([]);
  const token = await invite(communityId, emails.later);
  expect(invitationPreviewSchema.parse(await (await get("/api/invitations/" + token, later)).json()).chatHistory).toBe("all");
  expect((await accept(token, later, "Later")).status).toBe(201);
  const everything = await timeline(later, "community", "?beforeSequence=1000&limit=50");
  expect(everything.items).toHaveLength(7);
  expect((await search(later, "zebra")).items.length).toBeGreaterThan(0);
  expect(app.db.select().from(chatReadPosition).where(eq(chatReadPosition.memberId, membershipId(emails.later))).all()
    .map((row) => row.historyFloor)).toEqual([null, null]);

  expect((await setHistory("after-join", "all")).status).toBe(200);
  expect(ids((await timeline(later, "community", "?beforeSequence=1000&limit=50")).items)).toContain(oldOwner.id);
  expect(ids((await search(late, "zebra")).items)).toEqual([]);
  const lateId = membershipId(emails.late);
  app.db.update(membership).set({ status: "suspended" }).where(eq(membership.id, lateId)).run();
  expect((await get(base() + "/messages", late)).status).toBe(404);
  app.db.update(membership).set({ status: "active" }).where(eq(membership.id, lateId)).run();
  expect(ids((await timeline(late)).items)).not.toContain(oldOwner.id);
  expect((await get(base() + `/messages?around=${oldOwner.id}`, late)).status).toBe(404);
});

it("applies the rule per community for the same login", async () => {
  const sent = await app.request(base("community", otherCommunityId) + "/messages", { cookie: other, headers: { "idempotency-key": randomUUID() }, json: { body: "Zebra elsewhere" } });
  expect(sent.status).toBe(201);
  const token = await invite(otherCommunityId, emails.late, other);
  expect(invitationPreviewSchema.parse(await (await get("/api/invitations/" + token, late)).json()).chatHistory).toBe("all");
  expect((await accept(token, late, "Elsewhere")).status).toBe(201);
  const elsewhere = withoutNotices(chatPageSchema.parse(await (await get(base("community", otherCommunityId) + "/messages?beforeSequence=100", late)).json()));
  expect(elsewhere.items.map(({ body }) => body)).toEqual(["Zebra elsewhere"]);
  expect((await search(late, "zebra")).items).toEqual([]);
  const ownerOfFresh = await createCommunity("Fresh start", late);
  const first = await app.request(base("community", ownerOfFresh) + "/messages", { cookie: late, headers: { "idempotency-key": randomUUID() }, json: { body: "Zebra first" } });
  expect(first.status).toBe(201);
  expect(chatPageSchema.parse(await (await get(base("community", ownerOfFresh) + "/messages", late)).json()).items).toHaveLength(1);
});
