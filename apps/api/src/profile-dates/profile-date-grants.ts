import { ConflictException } from "@nestjs/common";
import { and, eq, exists, inArray, ne, sql } from "drizzle-orm";
import type { AppDatabase } from "../db/database.js";
import { activeCommunityMember } from "#platform/api";
import { membership, user } from "#platform/api/schema";
import { profileDateEntry, profileDateGrant } from "../db/schema.js";

export type Transaction = Parameters<Parameters<AppDatabase["transaction"]>[0]>[0];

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
 * (suspension, leaving, removal) must call this in the same transaction.
 */
export function revokeReceivedGrants(tx: Transaction, communityId: string, recipientId: string) {
  bumpEntriesWithGrants(tx, communityId, eq(profileDateGrant.recipientId, recipientId));
  tx.delete(profileDateGrant).where(and(
    eq(profileDateGrant.communityId, communityId), eq(profileDateGrant.recipientId, recipientId),
  )).run();
}

export function replaceGrants(
  tx: Transaction, scope: { communityId: string; membershipId: string; fieldId: string }, recipientIds: string[],
) {
  tx.delete(profileDateGrant).where(and(
    eq(profileDateGrant.communityId, scope.communityId), eq(profileDateGrant.membershipId, scope.membershipId),
    eq(profileDateGrant.fieldId, scope.fieldId),
  )).run();
  for (const recipientId of recipientIds) tx.insert(profileDateGrant).values({ ...scope, recipientId }).run();
}

/** One response for every unavailable recipient so it cannot be used to probe other memberships. */
export function requireAvailableRecipients(tx: Transaction, communityId: string, actorId: string, recipientIds: string[]) {
  if (recipientIds.length === 0) return;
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
