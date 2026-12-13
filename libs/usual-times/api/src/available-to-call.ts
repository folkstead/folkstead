import { and, eq, inArray } from "drizzle-orm";
import { usualTimeSlotsSchema } from "#usual-times/contracts";
import type { UsualDay, UsualPart, UsualTimeSlot } from "#usual-times/contracts";
import { blockedMemberIds } from "#direct-messages/api";
import { activeCommunityMember } from "#platform/api";
import type { Database } from "#platform/api";
import { membership, user } from "#platform/api/schema";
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
 * Which of the subjects show the Available to call badge to the viewer right now: opted in for this community, with
 * a zone and a grid that covers the current cell, and no block with the viewer. The viewer sees their own badge.
 */
export function availableToCallIds(
  db: Pick<Database, "select">,
  { communityId, viewerId, subjectIds, now }: { communityId: string; viewerId: string; subjectIds: string[]; now: Date },
): Set<string> {
  if (subjectIds.length === 0) return new Set();
  const rows = db.select({ id: membership.id, slots: accountUsualTimes.slots, timeZone: accountUsualTimes.timeZone })
    .from(availableToCall)
    .innerJoin(membership, and(eq(membership.communityId, availableToCall.communityId), eq(membership.id, availableToCall.membershipId)))
    .innerJoin(user, eq(user.id, membership.accountId))
    .innerJoin(accountUsualTimes, eq(accountUsualTimes.accountId, membership.accountId))
    .where(and(eq(availableToCall.communityId, communityId), inArray(availableToCall.membershipId, subjectIds), activeCommunityMember())).all();
  if (rows.length === 0) return new Set();
  const blocked = rows.some(({ id }) => id !== viewerId) ? blockedMemberIds(db, communityId, viewerId) : new Set<string>();
  const available = new Set<string>();
  for (const { id, slots, timeZone } of rows) {
    if (timeZone === null || (id !== viewerId && blocked.has(id))) continue;
    const current = usualSlotAt(now, timeZone);
    if (current === null) continue;
    if (usualTimeSlotsSchema.parse(JSON.parse(slots)).some(({ day, part }) => day === current.day && part === current.part)) available.add(id);
  }
  return available;
}
