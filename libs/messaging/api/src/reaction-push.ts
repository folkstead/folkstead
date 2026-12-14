import type { ReactionPushReference } from "#contracts/notifications";
import type { Database } from "#platform/api";

export const REACTION_PUSH = Symbol("reactionPush");

/** Changes a reaction's alert in the same transaction as the reaction itself. */
export type ReactionPush = (
  tx: Parameters<Parameters<Database["transaction"]>[0]>[0],
  reference: ReactionPushReference,
  active: boolean,
  now: Date,
) => void;
