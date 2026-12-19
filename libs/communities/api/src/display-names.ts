import { BadRequestException } from "@nestjs/common";
import { and, eq, ne } from "drizzle-orm";
import type { Database } from "#platform/api";
import { membership, user } from "#platform/api/schema";
import { activeCommunityMember, comparableDisplayName } from "#platform/api";

export const displayNameTaken = "That name is already used in this community. Choose a different one.";

/** Whether an active member, other than `exceptMembershipId`, holds this name in the community. */
export function displayNameInUse(db: Pick<Database, "select">, communityId: string, displayName: string, exceptMembershipId?: string) {
  const wanted = comparableDisplayName(displayName);
  return db.select({ displayName: membership.displayName }).from(membership)
    .innerJoin(user, eq(user.id, membership.accountId))
    .where(and(
      eq(membership.communityId, communityId),
      activeCommunityMember(),
      exceptMembershipId === undefined ? undefined : ne(membership.id, exceptMembershipId),
    )).all().some((other) => comparableDisplayName(other.displayName) === wanted);
}

/**
 * Call inside the write transaction that inserts or renames a membership.
 * Only other active members block a name, and a member keeping their current name
 * (even a pre-existing duplicate) is never rejected.
 */
export function assertDisplayNameAvailable(
  db: Pick<Database, "select">,
  communityId: string,
  displayName: string,
  current?: { membershipId: string; displayName: string },
) {
  if (current && comparableDisplayName(current.displayName) === comparableDisplayName(displayName)) return;
  if (displayNameInUse(db, communityId, displayName, current?.membershipId)) {
    throw new BadRequestException({ code: "INVALID_INPUT", fieldErrors: { displayName: [displayNameTaken] } });
  }
}
