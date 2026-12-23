import { Inject, Injectable } from "@nestjs/common";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { suggestedTimesLimit, usualDays, usualParts, usualTimeSlotsSchema, usualWindowSchema } from "#usual-times/contracts";
import type { SuggestedTimes, WindowFit } from "#usual-times/contracts";
import { activeCommunityMember, DATABASE, membership, MembershipGuard, requireFeature, user, validation } from "#platform/api";
import type { Database } from "#platform/api";
import { accountUsualTimes } from "./schema.js";
import { matchUsualWindow } from "./usually-free.js";

function activeMembers(db: Pick<Database, "select">, communityId: string) {
  return db.select({ id: membership.id, slots: accountUsualTimes.slots, timeZone: accountUsualTimes.timeZone }).from(membership)
    .innerJoin(user, eq(user.id, membership.accountId))
    .leftJoin(accountUsualTimes, eq(accountUsualTimes.accountId, membership.accountId))
    .where(and(eq(membership.communityId, communityId), activeCommunityMember())).all();
}

/** Totals only: a member's grid is counted but never attributed, and only for this community's active members. */
@Injectable()
export class SuggestedTimesService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(MembershipGuard) private readonly memberships: MembershipGuard,
  ) {}

  fit(accountId: string, communityId: string, body: unknown, query: unknown): WindowFit {
    return this.db.transaction((tx) => {
      const { community } = this.memberships.require(accountId, communityId);
      requireFeature(community, "meetups");
      validation(z.strictObject({}), query);
      const { startAt, durationMinutes } = validation(usualWindowSchema, body);
      const members = activeMembers(tx, communityId);
      const { free, membersShared, membersKnown } = matchUsualWindow(members, { startAt: new Date(startAt), durationMinutes });
      return { membersTotal: members.length, membersShared, membersKnown, suits: free.size };
    });
  }

  read(accountId: string, communityId: string): SuggestedTimes {
    return this.db.transaction((tx) => {
      this.memberships.require(accountId, communityId);
      const members = activeMembers(tx, communityId);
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
