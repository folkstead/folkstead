import { randomUUID } from "node:crypto";
import { and, eq, exists, or } from "drizzle-orm";
import type { Database, MemberBlocks } from "#platform/api";
import { directBlock, directConversation } from "./schema.js";

type Reader = Pick<Database, "select">;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

function orderedPair(first: string, second: string): [string, string] {
  return first < second ? [first, second] : [second, first];
}

/** The other members of every conversation of `memberId` where either participant has set a block. */
export function blockedMemberIds(db: Reader, communityId: string, memberId: string): Set<string> {
  const rows = db.select({ low: directConversation.lowMemberId, high: directConversation.highMemberId }).from(directConversation).where(and(
    eq(directConversation.communityId, communityId),
    or(eq(directConversation.lowMemberId, memberId), eq(directConversation.highMemberId, memberId)),
    exists(db.select({ one: directBlock.blockerId }).from(directBlock).where(and(
      eq(directBlock.communityId, directConversation.communityId), eq(directBlock.conversationId, directConversation.id),
    ))),
  )).all();
  return new Set(rows.map(({ low, high }) => (low === memberId ? high : low)));
}

/** Whether `blockerId` has blocked `blockedId` in this community. */
export function isBlockedBy(db: Reader, communityId: string, blockerId: string, blockedId: string): boolean {
  if (blockerId === blockedId) return false;
  const [lowMemberId, highMemberId] = orderedPair(blockerId, blockedId);
  const found = db.select({ one: directBlock.blockerId }).from(directBlock)
    .innerJoin(directConversation, and(
      eq(directConversation.communityId, directBlock.communityId), eq(directConversation.id, directBlock.conversationId),
    )).where(and(
      eq(directConversation.communityId, communityId),
      eq(directConversation.lowMemberId, lowMemberId),
      eq(directConversation.highMemberId, highMemberId),
      eq(directBlock.blockerId, blockerId),
    )).get();
  return found !== undefined;
}

/** Sets or clears a community-scoped block regardless of whether Direct Messages is on. */
export function setMemberBlocked(
  tx: Transaction,
  { communityId, blockerId, blockedId, blocked }: { communityId: string; blockerId: string; blockedId: string; blocked: boolean },
): boolean {
  const [lowMemberId, highMemberId] = orderedPair(blockerId, blockedId);
  const pair = tx.select({ id: directConversation.id }).from(directConversation).where(and(
    eq(directConversation.communityId, communityId),
    eq(directConversation.lowMemberId, lowMemberId),
    eq(directConversation.highMemberId, highMemberId),
  )).get();
  if (!blocked) {
    if (!pair) return false;
    return tx.delete(directBlock).where(and(
      eq(directBlock.communityId, communityId), eq(directBlock.conversationId, pair.id), eq(directBlock.blockerId, blockerId),
    )).run().changes > 0;
  }
  const now = new Date();
  const conversationId = pair?.id ?? randomUUID();
  if (!pair) {
    tx.insert(directConversation).values({
      id: conversationId, communityId, lowMemberId, highMemberId, createdById: blockerId,
      createOperationKey: conversationId, createFingerprint: "profile-block", createdAt: now, lastActivityAt: now,
    }).run();
  }
  return tx.insert(directBlock).values({ communityId, conversationId, blockerId, createdAt: now }).onConflictDoNothing().run().changes > 0;
}

/** Direct Messages' answer to Core's block operations, asked whether or not Direct Messages is on (decision 31). */
export const directMessageBlocks: MemberBlocks = {
  blockedWith: blockedMemberIds,
  blockedBy: isBlockedBy,
  setBlocked: setMemberBlocked,
};
