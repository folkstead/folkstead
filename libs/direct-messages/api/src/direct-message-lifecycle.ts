import { and, eq } from "drizzle-orm";
import type { MemberLifecycleSource } from "#platform/api";
import { directBlock, directMute, directReadPosition } from "./schema.js";

export const directMessageLifecycle: MemberLifecycleSource = {
  feature: "direct-messages",
  joined: () => undefined,
  suspended: () => undefined,
  left: () => undefined,
  accountDeleted: () => undefined,
  removed(tx, { communityId, membershipId }) {
    for (const table of [directMute, directReadPosition]) {
      tx.delete(table).where(and(eq(table.communityId, communityId), eq(table.memberId, membershipId))).run();
    }
    // A surviving participant keeps their own block and conversation history.
    tx.delete(directBlock).where(and(eq(directBlock.communityId, communityId), eq(directBlock.blockerId, membershipId))).run();
  },
};
