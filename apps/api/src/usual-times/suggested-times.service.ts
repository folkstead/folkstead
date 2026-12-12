import { Inject, Injectable } from "@nestjs/common";
import { and, eq } from "drizzle-orm";
import { suggestedTimesLimit, usualDays, usualParts, usualTimeSlotsSchema } from "../../../../libs/contracts/src/usual-times.js";
import type { SuggestedTimes } from "../../../../libs/contracts/src/usual-times.js";
import { activeCommunityMember, MembershipGuard } from "../communities/membership.guard.js";
import { DATABASE } from "../db/database.js";
import type { AppDatabase } from "../db/database.js";
import { accountUsualTimes, membership, user } from "../db/schema.js";

/** Totals only: a member's grid is counted but never attributed, and only for this community's active members. */
@Injectable()
export class SuggestedTimesService {
  constructor(
    @Inject(DATABASE) private readonly db: AppDatabase,
    @Inject(MembershipGuard) private readonly memberships: MembershipGuard,
  ) {}

  read(accountId: string, communityId: string): SuggestedTimes {
    return this.db.transaction((tx) => {
      this.memberships.require(accountId, communityId);
      const members = tx.select({ slots: accountUsualTimes.slots }).from(membership)
        .innerJoin(user, eq(user.id, membership.accountId))
        .leftJoin(accountUsualTimes, eq(accountUsualTimes.accountId, membership.accountId))
        .where(and(eq(membership.communityId, communityId), activeCommunityMember())).all();
      const counts = new Map<string, number>();
      let membersShared = 0;
      for (const { slots } of members) {
        const parsed = slots === null ? [] : usualTimeSlotsSchema.parse(JSON.parse(slots));
        if (parsed.length > 0) membersShared += 1;
        for (const { day, part } of parsed) counts.set(day + ":" + part, (counts.get(day + ":" + part) ?? 0) + 1);
      }
      const suggestions = usualDays.flatMap((day) => usualParts.map((part) => ({ day, part, suits: counts.get(day + ":" + part) ?? 0 })))
        .filter(({ suits }) => suits > 0)
        .sort((a, b) => b.suits - a.suits) // stable: ties keep day then part order
        .slice(0, suggestedTimesLimit);
      return { membersTotal: members.length, membersShared, suggestions };
    });
  }
}
