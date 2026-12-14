import type { Database } from "#platform/api";

export const DIRECT_MESSAGE_PUSH = Symbol("directMessagePush");

export interface DirectMessagePushReference {
  communityId: string;
  recipientId: string;
  actorId: string;
  messageId: string;
}

/** Queues references in the message transaction. The application supplies the delivery system. */
export type DirectMessagePush = (
  tx: Parameters<Parameters<Database["transaction"]>[0]>[0],
  message: DirectMessagePushReference,
  now: Date,
) => void;
