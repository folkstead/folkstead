import { and, eq, inArray } from "drizzle-orm";
import { usualTimeSlotsSchema } from "#usual-times/contracts";
import type { UsualDay, UsualPart, UsualTimeSlot } from "#usual-times/contracts";
import type { MemberBadgeSource, MemberLifecycleSource } from "#platform/api";
import { membership } from "#platform/api/schema";
import { accountUsualTimes, availableToCall } from "./schema.js";

const weekdays: Record<string, UsualDay> = { Mon: "mon", Tue: "tue", Wed: "wed", Thu: "thu", Fri: "fri", Sat: "sat", Sun: "sun" };

/** The usual-times cell that contains `now` in the zone: before noon, noon to 5, and after 5. An invalid zone has none. */
export function usualSlotAt(now: Date, timeZone: string): UsualTimeSlot | null {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", hour: "numeric", hourCycle: "h23" }).formatToParts(now);
  } catch {
    return null;
  }
  const day = weekdays[parts.find(({ type }) => type === "weekday")?.value ?? ""];
  const hour = Number(parts.find(({ type }) => type === "hour")?.value);
  if (day === undefined || !Number.isInteger(hour)) return null;
  const part: UsualPart = hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening";
  return { day, part };
}

/**
 * Who wears the Available to call badge now, among subjects Core has already limited to members the viewer can see
 * (active, and with no block): opted in for this community, with a zone and a grid that covers the current cell.
 * One query for the whole batch.
 */
export const availableToCallBadge: MemberBadgeSource = {
  feature: "available-to-call",
  wearers(db, { communityId, subjectIds, now }) {
    if (subjectIds.length === 0) return new Set();
    const rows = db.select({ id: membership.id, slots: accountUsualTimes.slots, timeZone: accountUsualTimes.timeZone })
      .from(availableToCall)
      .innerJoin(membership, and(eq(membership.communityId, availableToCall.communityId), eq(membership.id, availableToCall.membershipId)))
      .innerJoin(accountUsualTimes, eq(accountUsualTimes.accountId, membership.accountId))
      .where(and(eq(availableToCall.communityId, communityId), inArray(availableToCall.membershipId, subjectIds))).all();
    const available = new Set<string>();
    for (const { id, slots, timeZone } of rows) {
      if (timeZone === null) continue;
      const current = usualSlotAt(now, timeZone);
      if (current === null) continue;
      if (usualTimeSlotsSchema.parse(JSON.parse(slots)).some(({ day, part }) => day === current.day && part === current.part)) available.add(id);
    }
    return available;
  },
};

/**
 * What Available to call does when a member's access changes (decisions 23 and 31). Joining adds nothing. A suspended member keeps their choice;
 * the visibility question hides the badge until access returns. Leaving removes the choice for that community, and deleting
 * the account removes it for every community. These run whether or not the feature is on.
 */
export const availableToCallLifecycle: MemberLifecycleSource = {
  feature: "available-to-call",
  joined: () => undefined,
  suspended: () => undefined,
  left(tx, { communityId, membershipId }) {
    tx.delete(availableToCall).where(and(eq(availableToCall.communityId, communityId), eq(availableToCall.membershipId, membershipId))).run();
  },
  accountDeleted(tx, accountId) {
    tx.delete(availableToCall).where(inArray(availableToCall.membershipId, tx.select({ id: membership.id }).from(membership).where(eq(membership.accountId, accountId)))).run();
  },
};
