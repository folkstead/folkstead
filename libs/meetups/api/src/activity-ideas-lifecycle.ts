import { and, eq, isNull, sql } from "drizzle-orm";
import type { MemberLifecycleSource } from "#platform/api";
import { membership } from "#platform/api/schema";
import { activityIdea, activityIdeaInterest } from "./schema.js";

type Transaction = Parameters<MemberLifecycleSource["left"]>[0];
type Member = Parameters<MemberLifecycleSource["left"]>[1];

function withdraw(tx: Transaction, { communityId, membershipId }: Member) {
  tx.delete(activityIdeaInterest).where(and(
    eq(activityIdeaInterest.communityId, communityId), eq(activityIdeaInterest.memberId, membershipId),
  )).run();
  tx.update(activityIdea).set({ organizerId: null, version: sql`${activityIdea.version} + 1` }).where(and(
    eq(activityIdea.communityId, communityId), eq(activityIdea.organizerId, membershipId), isNull(activityIdea.closedAt),
  )).run();
}

function leave(tx: Transaction, member: Member) {
  withdraw(tx, member);
  tx.delete(activityIdea).where(and(eq(activityIdea.communityId, member.communityId), eq(activityIdea.authorId, member.membershipId))).run();
}

export const activityIdeasLifecycle: MemberLifecycleSource = {
  feature: "meetups",
  joined() {},
  suspended: withdraw,
  left: leave,
  removed: withdraw,
  accountDeleted(tx, accountId) {
    const memberRows = tx.select({ communityId: membership.communityId, membershipId: membership.id }).from(membership)
      .where(eq(membership.accountId, accountId)).all();
    for (const member of memberRows) leave(tx, member);
  },
};
