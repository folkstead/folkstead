import { eq } from "drizzle-orm";
import { usualTimeSlotsSchema } from "#usual-times/contracts";
import type { MemberAccessStatusSource } from "#platform/api";
import { membership } from "#platform/api/schema";
import { accountUsualTimes } from "./schema.js";

/** Whether each member has saved any usual times, for Member Access. The times, the zone, and who is free now stay here. */
export const usualTimesAccessStatus: MemberAccessStatusSource = {
  statuses(db, { community }) {
    const rows = db.select({ id: membership.id, slots: accountUsualTimes.slots }).from(membership)
      .innerJoin(accountUsualTimes, eq(accountUsualTimes.accountId, membership.accountId))
      .where(eq(membership.communityId, community.id)).all();
    // Dismissing the first prompt saves an empty list, which is not a set schedule.
    return new Map(rows.map(({ id, slots }) => [id, { usualTimesSet: usualTimeSlotsSchema.parse(JSON.parse(slots)).length > 0 }]));
  },
};
