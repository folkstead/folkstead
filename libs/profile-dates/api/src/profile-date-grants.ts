import { ConflictException } from "@nestjs/common";
import { and, eq, exists, inArray, ne, or, sql } from "drizzle-orm";
import type { Database, MemberLifecycleSource } from "#platform/api";
import { activeCommunityMember } from "#platform/api";
import { membership, user } from "#platform/api/schema";
import { profileCelebrationConsent, profileDateCelebration, profileDateEntry, profileDateGrant, profileRequiredDismissal } from "./schema.js";

export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

const hasGrant = (...conditions: (ReturnType<typeof eq> | undefined)[]) => exists(
  sql`(select 1 from ${profileDateGrant} where ${and(
    eq(profileDateGrant.communityId, profileDateEntry.communityId),
    eq(profileDateGrant.membershipId, profileDateEntry.membershipId),
    eq(profileDateGrant.fieldId, profileDateEntry.fieldId),
    ...conditions,
  )})`,
);

/** Entries with a changed audience get a new version so forms loaded earlier cannot silently restore it. */
function bumpEntriesWithGrants(tx: Transaction, communityId: string, ...conditions: (ReturnType<typeof eq> | undefined)[]) {
  tx.update(profileDateEntry).set({ version: sql`${profileDateEntry.version} + 1` })
    .where(and(eq(profileDateEntry.communityId, communityId), hasGrant(...conditions))).run();
}

/** Selected Members is no longer offered for these fields: their grants are withdrawn and the values become Only Me. */
export function clearFieldGrants(tx: Transaction, communityId: string, fieldIds: string[]) {
  if (fieldIds.length === 0) return;
  bumpEntriesWithGrants(tx, communityId, inArray(profileDateGrant.fieldId, fieldIds));
  tx.delete(profileDateGrant).where(and(
    eq(profileDateGrant.communityId, communityId), inArray(profileDateGrant.fieldId, fieldIds),
  )).run();
}

/**
 * Withdraws every date shared with a membership. Any flow that ends or pauses a membership's access
 * (suspension, leaving, removal) must do this in the same transaction; they reach it through {@link profileDatesLifecycle}.
 */
export function revokeReceivedGrants(tx: Transaction, communityId: string, recipientId: string) {
  bumpEntriesWithGrants(tx, communityId, eq(profileDateGrant.recipientId, recipientId));
  tx.delete(profileDateGrant).where(and(
    eq(profileDateGrant.communityId, communityId), eq(profileDateGrant.recipientId, recipientId),
  )).run();
}

/**
 * Permanently withdraws Selected Members grants in both directions between a blocked pair,
 * bumping affected entry versions so stale forms cannot silently restore them.
 */
export function revokePairGrants(tx: Transaction, communityId: string, firstId: string, secondId: string) {
  const between = or(
    and(eq(profileDateGrant.membershipId, firstId), eq(profileDateGrant.recipientId, secondId)),
    and(eq(profileDateGrant.membershipId, secondId), eq(profileDateGrant.recipientId, firstId)),
  );
  bumpEntriesWithGrants(tx, communityId, between);
  tx.delete(profileDateGrant).where(and(eq(profileDateGrant.communityId, communityId), between)).run();
}

/**
 * What Profile Dates does when a member's access changes (decisions 16 and 31 in docs/plans/community-features.md): dates
 * shared with a member who is suspended or leaves are withdrawn, in the transaction that changes their access, and stay
 * withdrawn when access returns. Profile fields are core, so this names no feature. Folkstead has no flow yet for deleting
 * an account; whichever slice builds one adds what it removes here.
 */
export const profileDatesLifecycle: MemberLifecycleSource = {
  joined: () => undefined,
  suspended(tx, { communityId, membershipId }) {
    revokeReceivedGrants(tx, communityId, membershipId);
  },
  left(tx, { communityId, membershipId }) {
    revokeReceivedGrants(tx, communityId, membershipId);
  },
  removed(tx, { communityId, membershipId }) {
    revokeReceivedGrants(tx, communityId, membershipId);
    for (const table of [profileDateEntry, profileRequiredDismissal, profileCelebrationConsent, profileDateCelebration]) {
      tx.delete(table).where(and(eq(table.communityId, communityId), eq(table.membershipId, membershipId))).run();
    }
  },
  blocked(tx, { communityId, blockerId, blockedId }) {
    revokePairGrants(tx, communityId, blockerId, blockedId);
  },
  accountDeleted: () => undefined,
};

export function replaceGrants(
  tx: Transaction, scope: { communityId: string; membershipId: string; fieldId: string }, recipientIds: string[],
) {
  tx.delete(profileDateGrant).where(and(
    eq(profileDateGrant.communityId, scope.communityId), eq(profileDateGrant.membershipId, scope.membershipId),
    eq(profileDateGrant.fieldId, scope.fieldId),
  )).run();
  for (const recipientId of recipientIds) tx.insert(profileDateGrant).values({ ...scope, recipientId }).run();
}

/** One response for every unavailable recipient (including blocked pairs) so it cannot be used to probe memberships or blocks. */
export function requireAvailableRecipients(
  tx: Transaction, communityId: string, actorId: string, recipientIds: string[], blockedIds: ReadonlySet<string> = new Set(),
) {
  if (recipientIds.length === 0) return;
  if (recipientIds.some((id) => blockedIds.has(id))) {
    throw new ConflictException({
      code: "PROFILE_DATE_RECIPIENTS_UNAVAILABLE", message: "Some selected members are no longer available.",
    });
  }
  const available = tx.select({ id: membership.id }).from(membership).innerJoin(user, eq(user.id, membership.accountId))
    .where(and(
      eq(membership.communityId, communityId), inArray(membership.id, recipientIds), ne(membership.id, actorId),
      activeCommunityMember(),
    )).all();
  if (available.length !== recipientIds.length) {
    throw new ConflictException({
      code: "PROFILE_DATE_RECIPIENTS_UNAVAILABLE", message: "Some selected members are no longer available.",
    });
  }
}
