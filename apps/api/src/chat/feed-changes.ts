import { EventEmitter } from "node:events";
import { Injectable, Module } from "@nestjs/common";
import { and, eq, sql } from "drizzle-orm";
import type { ChatFeed } from "../../../../libs/contracts/src/chat.js";
import type { AppDatabase } from "../db/database.js";
import { chatChange, chatFeedHead } from "../db/schema.js";

type Transaction = Parameters<Parameters<AppDatabase["transaction"]>[0]>[0];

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

// A new message from a member, published after commit. Only shared feeds and direct messages publish; automated notices do not.
export interface ChatArrival {
  communityId: string;
  messageId: string;
  authorMemberId: string;
  // Set for a direct message: the conversation and its two participants.
  conversation: null | { id: string; memberIds: readonly [string, string] };
}

@Injectable()
export class ChatArrivals {
  private readonly events = new EventEmitter().setMaxListeners(0);

  subscribe(communityId: string, listener: (arrival: ChatArrival) => void) {
    this.events.on(communityId, listener);
    return () => this.events.off(communityId, listener);
  }

  publish(arrival: ChatArrival) {
    this.events.emit(arrival.communityId, arrival);
  }
}

@Module({ providers: [ChatFeedWakeups, ChatArrivals], exports: [ChatFeedWakeups, ChatArrivals] })
export class ChatFeedWakeupsModule {}
