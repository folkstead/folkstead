import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { ChatFeed } from "#contracts/chat";
import type { Database } from "#platform/api";
import { membership } from "#platform/api/schema";
import {
  chatFeedHead, chatMessage, chatReaction, chatReadPosition, directConversation, directMessage,
  directMessageReaction, directMute, directReadPosition, notificationPreference, virtueCrewIdentity, virtueCrewMessage,
} from "../db/schema.js";
import type { SyntheticChatHistory } from "./chat-history-fixture.js";
import { countChatHistory, matchesChatHistory } from "./chat-history-reconciliation.js";
import { translatedSequence } from "./prepare-chat-history.js";
import type { prepareChatHistory } from "./prepare-chat-history.js";
import { fixtureInstant } from "./synthetic-fixtures.js";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type PreparedHistory = ReturnType<typeof prepareChatHistory>;
type DestinationScope = { feed: ChatFeed } | { conversationId: string };

export function writeChatHistory(tx: Transaction, communityId: string, source: SyntheticChatHistory, history: PreparedHistory) {
  const members = tx.select({ sourceId: virtueCrewIdentity.sourceId, membershipId: virtueCrewIdentity.membershipId })
    .from(virtueCrewIdentity).where(eq(virtueCrewIdentity.communityId, communityId)).all();
  const membershipIds = new Map(members.map(({ sourceId, membershipId }) => [sourceId, membershipId]));
  const membershipIdFor = (id: number) => {
    const membershipId = membershipIds.get(id);
    if (membershipId === undefined) throw new Error("Missing imported membership");
    return membershipId;
  };

  for (const { scope, messages, cursors, muted } of history.groups.values()) {
    const place: DestinationScope = typeof scope === "string" ? { feed: scope } : { conversationId: randomUUID() };
    const head = { communityId, messageHead: messages.length };
    if ("feed" in place) {
      tx.insert(chatFeedHead).values({ ...head, feed: place.feed }).run();
    } else if (typeof scope !== "string") {
      const a = membershipIdFor(scope[0]);
      const b = membershipIdFor(scope[1]);
      const [lowMemberId, highMemberId] = a < b ? [a, b] : [b, a];
      const first = messages[0]?.source;
      const last = messages.at(-1)?.source;
      const creator = first?.authorId ?? muted.values().next().value ?? cursors.keys().next().value ?? scope[0];
      tx.insert(directConversation).values({
        ...head, id: place.conversationId, lowMemberId, highMemberId, createdById: membershipIdFor(creator),
        createOperationKey: place.conversationId, createFingerprint: "synthetic-import",
        createdAt: first?.createdAt ?? fixtureInstant, lastActivityAt: last?.createdAt ?? fixtureInstant,
      }).run();
    }

    // Store snapshots and head sequences directly. The live write services enqueue changes and notify members.
    for (const { source, destinationId, sequence, quoteMessageId, reactions } of messages) {
      const row = {
        id: destinationId, communityId, authorId: membershipIdFor(source.authorId), sequence, quoteMessageId,
        createOperationKey: destinationId, createFingerprint: "synthetic-import",
        body: !source.removedAt && source.body.trim() ? source.body : null,
        version: 1 + Number(source.editedAt !== undefined) + Number(source.removedAt !== undefined),
        reactionRevision: source.removedAt ? 0 : reactions.size,
        createdAt: source.createdAt, updatedAt: source.removedAt ?? source.editedAt ?? source.createdAt,
        removedAt: source.removedAt ?? null,
      };
      if ("feed" in place) tx.insert(chatMessage).values({ ...row, feed: place.feed }).run();
      else tx.insert(directMessage).values({ ...row, conversationId: place.conversationId }).run();
      tx.insert(virtueCrewMessage).values({ communityId, sourceId: source.id, messageId: destinationId, ...place }).run();
      if (source.removedAt) continue;
      for (const { memberId, emoji } of reactions.values()) {
        const reaction = { communityId, messageId: destinationId, memberId: membershipIdFor(memberId), emoji };
        if ("feed" in place) tx.insert(chatReaction).values({ ...reaction, feed: place.feed }).run();
        else tx.insert(directMessageReaction).values({ ...reaction, conversationId: place.conversationId }).run();
      }
    }

    for (const { memberId, lastReadId } of cursors.values()) {
      const cursor = { communityId, memberId: membershipIdFor(memberId), sequence: translatedSequence(messages, lastReadId), updatedAt: fixtureInstant };
      if ("feed" in place) tx.insert(chatReadPosition).values({ ...cursor, feed: place.feed }).run();
      else tx.insert(directReadPosition).values({ ...cursor, conversationId: place.conversationId }).run();
    }
    if ("conversationId" in place) {
      for (const sourceMemberId of muted) {
        tx.insert(directMute).values({ communityId, conversationId: place.conversationId, memberId: membershipIdFor(sourceMemberId) }).run();
      }
    }
  }

  // Store feed flags on the imported membership without invoking live notification services.
  const expectedPreferences = new Map([...history.feedMutes].map(([memberId, feeds]) => [
    membershipIdFor(memberId), { chatMuted: feeds.has("community"), announcementsMuted: feeds.has("announcements") },
  ]));
  for (const [membershipId, flags] of expectedPreferences) {
    tx.insert(notificationPreference).values({ membershipId, ...flags }).run();
  }
  const preferences = tx.select({ preference: notificationPreference }).from(notificationPreference)
    .innerJoin(membership, eq(membership.id, notificationPreference.membershipId))
    .where(eq(membership.communityId, communityId)).all().map(({ preference }) => preference);
  const preferencesMatch = preferences.length === expectedPreferences.size && preferences.every((row) => {
    const expected = expectedPreferences.get(row.membershipId);
    return expected && row.chatMuted === expected.chatMuted && row.announcementsMuted === expected.announcementsMuted
      && !row.muted && row.detail === "full";
  });
  const counts = countChatHistory(tx, communityId, preferences);
  return { counts, matches: preferencesMatch && matchesChatHistory(source, history, counts) };
}
