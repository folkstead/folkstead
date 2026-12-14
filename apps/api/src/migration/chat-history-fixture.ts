import type { ChatFeed } from "#contracts/chat";
import { fixtureInstant, identityFixture } from "./synthetic-fixtures.js";
import type { SyntheticCommunity } from "./synthetic-fixtures.js";
import { meetupHistoryFixture } from "./synthetic-meetups.js";

export type HistoryScope = ChatFeed | readonly [number, number];

export interface SyntheticChatMessage {
  id: number;
  scope: HistoryScope;
  authorId: number;
  body: string;
  createdAt: Date;
  editedAt?: Date;
  removedAt?: Date;
  quoteId?: number;
}

export interface SyntheticReadCursor {
  scope: HistoryScope;
  memberId: number;
  // The source uses the member's baseline when this feed or pair has no explicit cursor.
  lastReadId: number;
}

export interface SyntheticChatHistory {
  messages: readonly SyntheticChatMessage[];
  readCursors: readonly SyntheticReadCursor[];
  reactions: readonly { messageId: number; memberId: number; emoji: string }[];
  directMutes: readonly { memberId: number; peerId: number }[];
  sharedFeedMutes?: Readonly<Record<ChatFeed, readonly number[]>>;
}

export function chatHistoryFixture(variant: "first" | "second" = "first"): SyntheticCommunity & { chatHistory: SyntheticChatHistory } {
  return { ...identityFixture(variant), slug: `synthetic-chat-history-${variant}`, chatHistory: history() };
}

function history(): SyntheticChatHistory {
  const time = (hours: number) => new Date(fixtureInstant.getTime() + hours * 3_600_000);
  return {
    messages: [
      { id: 38, scope: [10, 7], authorId: 10, body: "Synthetic direct reply **with markup**", createdAt: time(9), quoteId: 11 },
      { id: 90, scope: "community", authorId: 1, body: "Synthetic reply to a removed message", createdAt: time(10), quoteId: 53 },
      { id: 2, scope: "community", authorId: 7, body: "Synthetic opening message", createdAt: time(1) },
      { id: 11, scope: [7, 10], authorId: 7, body: "Synthetic first private message", createdAt: time(4) },
      { id: 8, scope: "announcements", authorId: 1, body: "Synthetic announcement", createdAt: time(2) },
      { id: 44, scope: "announcements", authorId: 7, body: "Synthetic announcement reply", createdAt: time(6), quoteId: 8 },
      { id: 53, scope: "community", authorId: 4, body: "Synthetic removed content", createdAt: time(7), removedAt: time(11) },
      { id: 25, scope: "community", authorId: 10, body: "Synthetic edited message", createdAt: time(3), editedAt: time(12), quoteId: 2 },
      { id: 30, scope: [1, 10], authorId: 1, body: "Synthetic separate private message", createdAt: time(5) },
      { id: 70, scope: [7, 10], authorId: 7, body: "Synthetic removed private content", createdAt: time(8), removedAt: time(13) },
    ],
    readCursors: [
      { scope: "community", memberId: 1, lastReadId: 100 },
      { scope: "community", memberId: 10, lastReadId: 38 },
      { scope: "community", memberId: 7, lastReadId: 1 },
      { scope: "announcements", memberId: 10, lastReadId: 25 },
      { scope: "announcements", memberId: 1, lastReadId: 90 },
      { scope: [7, 10], memberId: 7, lastReadId: 30 },
      { scope: [10, 7], memberId: 10, lastReadId: 90 },
      { scope: [1, 10], memberId: 10, lastReadId: 30 },
    ],
    reactions: [
      { messageId: 2, memberId: 1, emoji: "👍" },
      { messageId: 2, memberId: 10, emoji: "👍" },
      { messageId: 2, memberId: 10, emoji: "❤️" },
      { messageId: 11, memberId: 10, emoji: "😂" },
      { messageId: 11, memberId: 7, emoji: "🎉" },
      { messageId: 38, memberId: 7, emoji: "😮" },
      { messageId: 44, memberId: 1, emoji: "🙏" },
    ],
    directMutes: [{ memberId: 7, peerId: 10 }],
    sharedFeedMutes: { community: [4, 10], announcements: [7, 10] },
  };
}

export function crewHistoryFixture(): SyntheticCommunity {
  return {
    ...chatHistoryFixture(),
    slug: "synthetic-crew-history",
    name: "Synthetic crew history",
    meetupHistory: meetupHistoryFixture().meetupHistory,
  };
}
