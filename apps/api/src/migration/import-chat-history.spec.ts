import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { expect, it, vi } from "vitest";
import { ChatFeedWakeups, ChatModule } from "#chat/api";
import { chatMessageSchema, chatPageSchema } from "#contracts/chat";
import { DirectMessagesModule } from "#direct-messages/api";
import { directConversationSchema, directMessagePageSchema, directMessageSchema, directUnreadSummarySchema } from "#direct-messages/contracts";
import { ChatArrivals, quietChatShareables, quietMessagePhotos } from "#messaging/api";
import { openFeatureTestApp } from "#platform/api-testing";
import { community, membership, user } from "#platform/api/schema";
import { openDatabase } from "../db/database.js";
import { chatFeedHead, chatMessage, directConversation, directMessage, directMute, virtueCrewIdentity, virtueCrewMessage } from "../db/schema.js";
import { chatHistoryFixture } from "./chat-history-fixture.js";
import type { SyntheticChatHistory } from "./chat-history-fixture.js";
import { importIdentities } from "./import-identities.js";

function found<T>(row: T | undefined): T {
  if (row === undefined) throw new Error("Expected an imported row");
  return row;
}

const expectedHistory = {
  communityMessages: 4, announcementMessages: 2, directMessages: 4, directConversations: 2, feedHeads: 2,
  messageMappings: 10, quotes: 4, reactions: 7, readCursors: 8, directMutes: 1,
  pushJobs: 0, activityLogEntries: 0, messageChanges: 0,
};

it("preserves history, scoped unread counts, reactions and private mutes through both feeds and direct directions", async () => {
  const push = vi.fn();
  const app = await openFeatureTestApp((db, auth) => [
    ChatModule.register(db, auth, { databasePath: ":memory:", staffEmails: [] }, quietChatShareables()),
    DirectMessagesModule.register(db, auth, quietMessagePhotos(), push),
  ]);
  try {
    const db = app.db;
    const feedWake = vi.spyOn(ChatFeedWakeups.prototype, "notify");
    const arrival = vi.spyOn(ChatArrivals.prototype, "publish");
    const first = importIdentities(db, chatHistoryFixture(), "commit");
    const second = importIdentities(db, chatHistoryFixture("second"), "commit");
    expect(feedWake).not.toHaveBeenCalled();
    expect(arrival).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    expect(first).toMatchObject({ outcome: "committed", issues: [], checkedDestination: expectedHistory, destination: expectedHistory });
    expect(second).toMatchObject({ outcome: "committed", issues: [], checkedDestination: expectedHistory, destination: expectedHistory });
    const firstId = found(first.communityId);
    const secondId = found(second.communityId);
    function mapping(sourceId: number, id = firstId) {
      return found(db.select().from(virtueCrewMessage)
        .where(and(eq(virtueCrewMessage.communityId, id), eq(virtueCrewMessage.sourceId, sourceId))).get());
    }
    function identity(sourceId: number, id = firstId) {
      const row = found(db.select({ email: user.email, accountId: user.id, status: user.status, memberId: membership.id })
        .from(virtueCrewIdentity).innerJoin(membership, eq(membership.id, virtueCrewIdentity.membershipId))
        .innerJoin(user, eq(user.id, membership.accountId))
        .where(and(eq(virtueCrewIdentity.communityId, id), eq(virtueCrewIdentity.sourceId, sourceId))).get());
      return { ...row, cookie: app.signIn(row.email) };
    }
    const owner = identity(1);
    const suspended = identity(4);
    const left = identity(7);
    const right = identity(10);
    const otherOwner = identity(1, secondId);
    expect(new Set([owner.accountId, owner.memberId, otherOwner.accountId, otherOwner.memberId]).size).toBe(4);
    expect(mapping(2).messageId).not.toBe(mapping(2, secondId).messageId);
    expect(() => db.update(virtueCrewMessage).set({ communityId: secondId, sourceId: 999 })
      .where(eq(virtueCrewMessage.messageId, mapping(2).messageId)).run()).toThrow(/FOREIGN KEY/);
    const chat = (feed: string, id = firstId) => `/api/communities/${id}/chat/${feed}/messages`;
    const direct = (id = firstId) => `/api/communities/${id}/direct-messages`;
    const pairId = found(mapping(11).conversationId ?? undefined);
    expect(mapping(38).conversationId).toBe(pairId);
    expect(mapping(30).conversationId).not.toBe(pairId);
    const pair = direct() + "/" + pairId;

    expect(owner.status).toBe("staged");
    expect((await app.request(chat("community"), { cookie: owner.cookie })).status).toBe(401);
    // Test only: make the staged accounts eligible to exercise real membership and participant guards.
    for (const { accountId } of [owner, suspended, left, right, otherOwner]) {
      db.update(user).set({ status: "active", emailFree: true }).where(eq(user.id, accountId)).run();
    }
    app.join(secondId, left.accountId, "Other profile");
    expect((await app.request(chat("community"), { cookie: suspended.cookie })).status).toBe(404);
    expect((await app.request(pair + "/messages", { cookie: owner.cookie })).status).toBe(404);
    expect((await app.request(pair + "/messages", { cookie: otherOwner.cookie })).status).toBe(404);
    expect((await app.request(direct(secondId) + "/" + pairId + "/messages", { cookie: left.cookie })).status).toBe(404);

    async function readChat(feed: string, cookie: string, id = firstId) {
      const response = await app.request(chat(feed, id), { cookie });
      expect(response.status).toBe(200);
      return chatPageSchema.parse(await response.json());
    }

    const caughtUp = await readChat("community", owner.cookie);
    expect(caughtUp).toMatchObject({ feedHead: 4, changeCursor: 0, readSequence: 4, firstUnreadSequence: null, unreadCount: 0 });
    expect(caughtUp.items.map(({ id, sequence }) => [id, sequence]))
      .toEqual([[mapping(2).messageId, 1], [mapping(25).messageId, 2], [mapping(53).messageId, 3], [mapping(90).messageId, 4]]);
    expect(caughtUp.items[0]?.reactions).toEqual(expect.arrayContaining([
      { emoji: "like", count: 2, isOwn: true }, { emoji: "love", count: 1, isOwn: false },
    ]));
    expect(caughtUp.items[1]).toMatchObject({
      body: "Synthetic edited message", edited: true, createdAt: "2026-01-05T15:00:00.000Z", updatedAt: "2026-01-06T00:00:00.000Z",
      quote: { messageId: mapping(2).messageId, unavailable: false },
    });
    expect(caughtUp.items[2]).toMatchObject({ removed: true, body: null, reactions: [], quote: null });
    expect(caughtUp.items[3]).toMatchObject({ quote: { messageId: mapping(53).messageId, unavailable: true, body: null } });
    const rightFeed = await readChat("community", right.cookie);
    expect(rightFeed).toMatchObject({ readSequence: 2, unreadCount: 1, firstUnreadSequence: 4 });
    expect((await readChat("community", left.cookie)).readSequence).toBe(0);
    const announcements = await readChat("announcements", right.cookie);
    expect(announcements).toMatchObject({ feedHead: 2, changeCursor: 0, readSequence: 1, unreadCount: 1, firstUnreadSequence: 2 });
    expect(announcements.items[1]?.quote?.messageId).toBe(mapping(8).messageId);
    expect((await readChat("announcements", owner.cookie)).unreadCount).toBe(0);
    expect((await readChat("community", left.cookie, secondId)).items.map(({ id }) => id))
      .toEqual([2, 25, 53, 90].map((id) => mapping(id, secondId).messageId));

    async function readPair(cookie: string) {
      const response = await app.request(pair + "/messages", { cookie });
      expect(response.status).toBe(200);
      return directMessagePageSchema.parse(await response.json());
    }

    const fromLeft = await readPair(left.cookie);
    const fromRight = await readPair(right.cookie);
    expect(fromLeft).toMatchObject({ feedHead: 3, changeCursor: 0, readSequence: 1, unreadCount: 1, firstUnreadSequence: 2 });
    expect(fromRight).toMatchObject({ feedHead: 3, changeCursor: 0, readSequence: 3, unreadCount: 0, firstUnreadSequence: null });
    expect(fromLeft.items.map(({ id, isOwn, sequence }) => [id, isOwn, sequence]))
      .toEqual([[mapping(11).messageId, true, 1], [mapping(38).messageId, false, 2], [mapping(70).messageId, true, 3]]);
    expect(fromRight.items.map(({ isOwn }) => isOwn)).toEqual([false, true, false]);
    expect(fromLeft.items[1]).toMatchObject({
      body: "Synthetic direct reply **with markup**",
      quote: { messageId: mapping(11).messageId, body: "Synthetic first private message", unavailable: false },
    });
    expect(fromLeft.items[2]).toMatchObject({ removed: true, body: null, updatedAt: "2026-01-06T01:00:00.000Z", reactions: [] });
    const rawRight = await (await app.request(pair + "/messages", { cookie: right.cookie })).text();
    expect(rawRight).not.toContain(left.memberId);
    expect(rawRight).not.toContain("Synthetic member 7");
    expect(fromLeft.items[0]?.reactions).toContainEqual({ emoji: "laugh", count: 1, isOwn: false });
    expect(fromRight.items[0]?.reactions).toContainEqual({ emoji: "laugh", count: 1, isOwn: true });
    expect(directConversationSchema.parse(await (await app.request(pair, { cookie: left.cookie })).json()))
      .toMatchObject({ muted: true, unreadCount: 1, lastActivityAt: "2026-01-05T20:00:00.000Z" });
    expect(directConversationSchema.parse(await (await app.request(pair, { cookie: right.cookie })).json()).muted).toBe(false);
    expect(directUnreadSummarySchema.parse(await (await app.request(direct() + "/summary", { cookie: left.cookie })).json())).toEqual({ unread: 0 });

    const forgedQuote = await app.request(pair + "/messages", {
      cookie: left.cookie, headers: { "idempotency-key": randomUUID() },
      json: { body: "Synthetic invalid quote", quoteMessageId: mapping(30).messageId },
    });
    expect(forgedQuote.status).toBe(404);
    const posted = await app.request(chat("community"), {
      cookie: owner.cookie, headers: { "idempotency-key": randomUUID() }, json: { body: "Synthetic post-import message" },
    });
    expect(posted.status).toBe(201);
    expect(chatMessageSchema.parse(await posted.json()).sequence).toBe(5);
    const sent = await app.request(pair + "/messages", {
      cookie: right.cookie, headers: { "idempotency-key": randomUUID() }, json: { body: "Synthetic post-import direct message" },
    });
    expect(sent.status).toBe(201);
    expect(directMessageSchema.parse(await sent.json()).sequence).toBe(4);
  } finally {
    vi.restoreAllMocks();
    await app.close();
  }
});

it("redacts reconciliation and rolls back both identities and history after dry run, write failure or count mismatch", () => {
  const storage = openDatabase(":memory:");
  try {
    const db = storage.db;
    const source = chatHistoryFixture();
    const expectEmpty = () => {
      expect(db.select().from(community).all()).toHaveLength(0);
      expect(db.select().from(user).all()).toHaveLength(0);
      expect(db.select().from(virtueCrewMessage).all()).toHaveLength(0);
      expect(db.select().from(chatFeedHead).all()).toHaveLength(0);
      expect(db.select().from(directConversation).all()).toHaveLength(0);
    };
    const dry = importIdentities(db, source, "dry-run");
    expect(dry).toMatchObject({ outcome: "dry-run", checkedDestination: expectedHistory, destination: { communityMessages: 0, directMessages: 0 } });
    expectEmpty();
    for (const trigger of ["ABORT, 'sensitive synthetic SQLite detail'", "IGNORE"]) {
      db.$client.exec(`CREATE TEMP TRIGGER fail_mute BEFORE INSERT ON direct_mute BEGIN SELECT RAISE(${trigger}); END`);
      const refused = importIdentities(db, source, "commit");
      expect(refused.outcome).toBe("refused");
      expect(refused.issues).toEqual([{ reason: trigger === "IGNORE" ? "destination-mismatch" : "destination-write-failed" }]);
      expect(refused.counts.members.mapped).toBe(0);
      expect(refused.counts.directMessages).toEqual({ source: 4, mapped: 0, omitted: 0, unresolved: 4 });
      expect(JSON.stringify(refused)).not.toContain("sensitive synthetic SQLite detail");
      expectEmpty();
      db.$client.exec("DROP TRIGGER fail_mute");
    }
    const committed = importIdentities(db, source, "commit");
    expect(committed.destination).toEqual(dry.checkedDestination);
    expect(committed.counts).toEqual(dry.counts);
    const report = JSON.stringify(committed);
    for (const { body } of source.chatHistory.messages) expect(report).not.toContain(body);
    expect(report).not.toContain("folded-hands");
    expect(report).not.toContain(source.slug);
    const replay = importIdentities(db, source, "commit");
    expect(replay.outcome).toBe("refused");
    expect(replay.issues).toContainEqual({ reason: "target-slug-exists" });
    expect(db.select().from(virtueCrewMessage).all()).toHaveLength(10);
    expect(db.select().from(directMute).all()).toHaveLength(1);
    expect(db.select().from(chatMessage).all().some(({ body }) => body === "Synthetic removed content")).toBe(false);
    expect(db.select().from(directMessage).all().some(({ body }) => body === "Synthetic removed private content")).toBe(false);
    expect(db.$client.pragma("foreign_key_check")).toEqual([]);
  } finally {
    storage.close();
  }
});

const repeatedMessages = (source: SyntheticChatHistory) => [...source.messages, ...source.messages];
const mapQuote = (source: SyntheticChatHistory, id: number, quoteId: number) =>
  source.messages.map((row) => row.id === id ? { ...row, quoteId } : row);

const fixtureHistory = chatHistoryFixture().chatHistory;

it.each([
  { source: { messages: repeatedMessages(fixtureHistory) }, reason: "duplicate-message" },
  { source: { messages: mapQuote(fixtureHistory, 38, 30) }, reason: "invalid-quote" },
  { source: { messages: mapQuote(fixtureHistory, 44, 2) }, reason: "invalid-quote" },
  { source: { reactions: [{ messageId: 11, memberId: 1, emoji: "👍" }] }, reason: "invalid-reaction" },
  { source: { readCursors: [{ scope: [7, 10] as const, memberId: 1, lastReadId: 11 }] }, reason: "invalid-read-cursor" },
  { source: { directMutes: [{ memberId: 1, peerId: 99 }] }, reason: "invalid-direct-mute" },
])("refuses $reason before writing the community", ({ source, reason }) => {
  const storage = openDatabase(":memory:");
  try {
    const report = importIdentities(storage.db, { ...chatHistoryFixture(), chatHistory: { ...fixtureHistory, ...source } }, "commit");
    expect(report.outcome).toBe("refused");
    expect(report.issues).toContainEqual(expect.objectContaining({ reason }));
    expect(storage.db.select().from(community).all()).toEqual([]);
    expect(storage.db.select().from(virtueCrewMessage).all()).toEqual([]);
  } finally {
    storage.close();
  }
});
