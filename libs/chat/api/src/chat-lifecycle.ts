import { and, eq } from "drizzle-orm";
import type { MemberLifecycleSource } from "#platform/api";
import { community } from "#platform/api/schema";
import { chatFeedHead, chatReadPosition } from "./schema.js";

/**
 * What Chat keeps for a member's place in its feeds (decisions 16 and 31). A member who joins starts read at each feed's tail, and
 * under the community's "after joining" history rule that tail becomes their history floor for good. It runs whether or not Chat is
 * on, so the floors are right when Chat returns. Chat keeps nothing else per member to change on suspension, leaving, or deletion.
 */
export const chatLifecycle: MemberLifecycleSource = {
  feature: "chat",
  joined(tx, { communityId, membershipId }) {
    const history = tx.select({ chatHistory: community.chatHistory }).from(community).where(eq(community.id, communityId)).get()?.chatHistory;
    const now = new Date();
    for (const feed of ["community", "announcements"] as const) {
      const sequence = tx.select({ sequence: chatFeedHead.messageHead }).from(chatFeedHead).where(and(
        eq(chatFeedHead.communityId, communityId), eq(chatFeedHead.feed, feed),
      )).get()?.sequence ?? 0;
      // The rule in force now is recorded for good: a floor at the current tail hides everything sent earlier.
      tx.insert(chatReadPosition).values({
        communityId, feed, memberId: membershipId, sequence, historyFloor: history === "after-join" ? sequence : null, updatedAt: now,
      }).run();
    }
  },
  suspended: () => undefined,
  left: () => undefined,
  accountDeleted: () => undefined,
};
