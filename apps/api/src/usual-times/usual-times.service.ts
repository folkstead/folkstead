import { Inject, Injectable } from "@nestjs/common";
import { and, eq, isNotNull } from "drizzle-orm";
import { saveUsualTimesSchema, usualDays, usualParts, usualTimeSlotsSchema } from "../../../../libs/contracts/src/usual-times.js";
import type { SelfUsualTimes, UsualTimeSlot } from "../../../../libs/contracts/src/usual-times.js";
import { MembershipGuard } from "../communities/membership.guard.js";
import { DATABASE } from "../db/database.js";
import type { AppDatabase } from "../db/database.js";
import { memberUsualTimes, meetupRsvp } from "../db/schema.js";
import { validation } from "../validation.js";

function canonical(slots: UsualTimeSlot[]) {
  const rank = ({ day, part }: UsualTimeSlot) => usualDays.indexOf(day) * usualParts.length + usualParts.indexOf(part);
  return [...slots].sort((a, b) => rank(a) - rank(b));
}

/** Usual times are private to their member in this slice: every query is keyed by the caller's own membership. */
@Injectable()
export class UsualTimesService {
  constructor(
    @Inject(DATABASE) private readonly db: AppDatabase,
    @Inject(MembershipGuard) private readonly memberships: MembershipGuard,
  ) {}

  read(accountId: string, communityId: string): SelfUsualTimes {
    return this.db.transaction((tx) => {
      const { membership: actor } = this.memberships.require(accountId, communityId);
      const row = tx.select().from(memberUsualTimes).where(and(
        eq(memberUsualTimes.communityId, communityId), eq(memberUsualTimes.membershipId, actor.id),
      )).get();
      if (row) return { slots: usualTimeSlotsSchema.parse(JSON.parse(row.slots)), promptDue: false };
      const answered = tx.select({ memberId: meetupRsvp.memberId }).from(meetupRsvp).where(and(
        eq(meetupRsvp.communityId, communityId), eq(meetupRsvp.memberId, actor.id), isNotNull(meetupRsvp.answer),
      )).limit(1).get();
      return { slots: [], promptDue: answered !== undefined };
    });
  }

  save(accountId: string, communityId: string, body: unknown): SelfUsualTimes {
    const { slots } = validation(saveUsualTimesSchema, body);
    const ordered = canonical(slots);
    return this.db.transaction((tx) => {
      const { membership: actor } = this.memberships.require(accountId, communityId);
      const values = { slots: JSON.stringify(ordered), updatedAt: new Date() };
      tx.insert(memberUsualTimes).values({ communityId, membershipId: actor.id, ...values })
        .onConflictDoUpdate({ target: [memberUsualTimes.communityId, memberUsualTimes.membershipId], set: values }).run();
      return { slots: ordered, promptDue: false };
    });
  }

  dismissPrompt(accountId: string, communityId: string) {
    this.db.transaction((tx) => {
      const { membership: actor } = this.memberships.require(accountId, communityId);
      tx.insert(memberUsualTimes).values({ communityId, membershipId: actor.id, slots: "[]", updatedAt: new Date() })
        .onConflictDoNothing().run();
    });
  }
}
