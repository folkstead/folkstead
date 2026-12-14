import type { ChatFeed } from "#contracts/chat";
import type { Database } from "#platform/api";

export const CHAT_POST_PUSH = Symbol("chatPostPush");

export type ChatPostPush = (
  tx: Parameters<Parameters<Database["transaction"]>[0]>[0],
  post: { communityId: string; feed: ChatFeed; authorId: string; id: string },
  now: Date,
) => void;
