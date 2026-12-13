import { and, eq, exists, or } from "drizzle-orm";
import type { Database } from "#platform/api";
import { directBlock, directConversation } from "./schema.js";

/** The other members of every conversation of `memberId` where either participant has set a block. */
export function blockedMemberIds(db: Pick<Database, "select">, communityId: string, memberId: string): Set<string> {
  const rows = db.select({ low: directConversation.lowMemberId, high: directConversation.highMemberId }).from(directConversation).where(and(
    eq(directConversation.communityId, communityId),
    or(eq(directConversation.lowMemberId, memberId), eq(directConversation.highMemberId, memberId)),
    exists(db.select({ one: directBlock.blockerId }).from(directBlock).where(and(
      eq(directBlock.communityId, directConversation.communityId), eq(directBlock.conversationId, directConversation.id),
    ))),
  )).all();
  return new Set(rows.map(({ low, high }) => (low === memberId ? high : low)));
}
