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
