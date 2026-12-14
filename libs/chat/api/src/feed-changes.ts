import { EventEmitter } from "node:events";
import { Injectable, Module } from "@nestjs/common";
import { and, eq, isNull, sql } from "drizzle-orm";
import type { ChatFeed } from "#contracts/chat";
import type { Database } from "#platform/api";
import { chatChange, chatFeedHead, chatMessage } from "./schema.js";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

export function recordChatChange(
  tx: Transaction,
  event: Omit<typeof chatChange.$inferInsert, "cursor">,
) {
  const head = tx.update(chatFeedHead).set({
    changeHead: sql`${chatFeedHead.changeHead} + 1`,
  }).where(and(eq(chatFeedHead.communityId, event.communityId), eq(chatFeedHead.feed, event.feed)))
    .returning({ cursor: chatFeedHead.changeHead }).get();
  if (!head) throw new Error("Missing chat feed head");
  tx.insert(chatChange).values({ ...event, cursor: head.cursor }).run();
}

export function recordMeetupPhotoChange(tx: Transaction, communityId: string, photoId: string) {
  const cards = tx.update(chatMessage).set({ version: sql`${chatMessage.version} + 1` })
    .where(and(eq(chatMessage.communityId, communityId), eq(chatMessage.feed, "community"), eq(chatMessage.meetupPhotoId, photoId), isNull(chatMessage.removedAt)))
    .returning({ messageId: chatMessage.id, messageVersion: chatMessage.version }).all();
  for (const card of cards) recordChatChange(tx, { communityId, feed: "community", kind: "meetup-updated", ...card });
  return cards.length > 0;
}

/** Reserves the next message sequence in a feed, creating the feed head on first use. */
export function reserveSequence(tx: Transaction, communityId: string, feed: ChatFeed) {
  tx.insert(chatFeedHead).values({ communityId, feed }).onConflictDoNothing().run();
  const head = tx.update(chatFeedHead).set({ messageHead: sql`${chatFeedHead.messageHead} + 1` })
    .where(and(eq(chatFeedHead.communityId, communityId), eq(chatFeedHead.feed, feed)))
    .returning({ sequence: chatFeedHead.messageHead }).get();
  if (!head) throw new Error("Missing chat feed head");
  return head.sequence;
}

@Injectable()
export class ChatFeedWakeups {
  private readonly events = new EventEmitter().setMaxListeners(0);

  subscribe(communityId: string, feed: ChatFeed, listener: () => void) {
    const key = `${communityId}:${feed}`;
    this.events.on(key, listener);
    return () => this.events.off(key, listener);
  }

  notify(communityId: string, feed: ChatFeed) {
    this.events.emit(`${communityId}:${feed}`);
  }
}

@Module({ providers: [ChatFeedWakeups], exports: [ChatFeedWakeups] })
export class ChatFeedWakeupsModule {}
