import { and, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import type { MemberLifecycleSource } from "#platform/api";
import { membership } from "#platform/api/schema";
import { quickInvite, quickInviteInterest, quickInviteMutation } from "./schema.js";

type Transaction = Parameters<MemberLifecycleSource["left"]>[0];
type Member = Parameters<MemberLifecycleSource["left"]>[1];

function withdraw(tx: Transaction, { communityId, membershipId }: Member) {
  tx.delete(quickInviteInterest).where(and(eq(quickInviteInterest.communityId, communityId),
    eq(quickInviteInterest.memberId, membershipId))).run();
}

function erase(tx: Transaction, { communityId, membershipId }: Member) {
  withdraw(tx, { communityId, membershipId });
  tx.delete(quickInviteMutation).where(and(eq(quickInviteMutation.communityId, communityId),
    eq(quickInviteMutation.memberId, membershipId))).run();
  tx.delete(quickInvite).where(and(eq(quickInvite.communityId, communityId), eq(quickInvite.organizerId, membershipId))).run();
}

function endParticipation(tx: Transaction, member: Member) {
  withdraw(tx, member);
  const now = new Date();
  tx.update(quickInvite).set({ cancelledAt: now, version: sql`${quickInvite.version} + 1` })
    .where(and(eq(quickInvite.communityId, member.communityId), eq(quickInvite.organizerId, member.membershipId),
      isNull(quickInvite.cancelledAt), gt(quickInvite.startAt, now))).run();
}

/** These writes also run while Meetups is disabled. Removed invites leave an unavailable reference in Chat. */
export const quickInviteLifecycle: MemberLifecycleSource = {
  feature: "meetups",
  joined: () => undefined,
  suspended: endParticipation,
  left: erase,
  removed: endParticipation,
  accountDeleted(tx, accountId) {
    const memberships = tx.select({ id: membership.id }).from(membership).where(eq(membership.accountId, accountId));
    tx.delete(quickInviteInterest).where(inArray(quickInviteInterest.memberId, memberships)).run();
    tx.delete(quickInviteMutation).where(inArray(quickInviteMutation.memberId, memberships)).run();
    tx.delete(quickInvite).where(inArray(quickInvite.organizerId, memberships)).run();
  },
};
