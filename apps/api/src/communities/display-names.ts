import { BadRequestException } from "@nestjs/common";
import { and, eq, ne } from "drizzle-orm";
import type { AppDatabase } from "../db/database.js";
import { membership, user } from "../db/schema.js";
import { activeCommunityMember } from "./membership.guard.js";

export const displayNameTaken = "That name is already used in this community. Choose a different one.";

/** Case-, width-, and spacing-insensitive form used only to compare names within one community. */
export function comparableDisplayName(name: string) {
  return name.trim().replace(/\s+/g, " ").normalize("NFKC").toLocaleLowerCase("en");
}

/**
 * Call inside the write transaction that inserts or renames a membership.
 * Only other active members block a name, and a member keeping their current name
 * (even a pre-existing duplicate) is never rejected.
 */
export function assertDisplayNameAvailable(
  db: Pick<AppDatabase, "select">,
  communityId: string,
  displayName: string,
  current?: { membershipId: string; displayName: string },
) {
  const wanted = comparableDisplayName(displayName);
  if (current && comparableDisplayName(current.displayName) === wanted) return;
  const others = db.select({ displayName: membership.displayName }).from(membership)
    .innerJoin(user, eq(user.id, membership.accountId))
    .where(and(
      eq(membership.communityId, communityId),
      activeCommunityMember(),
      current ? ne(membership.id, current.membershipId) : undefined,
    )).all();
  if (others.some((other) => comparableDisplayName(other.displayName) === wanted)) {
    throw new BadRequestException({ code: "INVALID_INPUT", fieldErrors: { displayName: [displayNameTaken] } });
  }
}
