import { eq } from "drizzle-orm";
import type { FeatureId } from "#contracts/features";
import { featureEnabled } from "#platform/api";
import type { Database } from "#platform/api";
import { community, membership } from "#platform/api/schema";

export const hourMs = 3_600_000;
export const dayMs = 24 * hourMs;

export function firstMatchingInstant(earlier: number, later: number, matches: (instant: number) => boolean) {
  while (later - earlier > 1) {
    const middle = Math.floor((earlier + later) / 2);
    if (matches(middle)) later = middle;
    else earlier = middle;
  }
  return new Date(later);
}

export function localDayEnd(formatter: Intl.DateTimeFormat, day: string, now: Date) {
  return firstMatchingInstant(now.getTime(), now.getTime() + 36 * hourMs, (instant) => formatter.format(instant) > day);
}

export function* scheduledCommunityDays(db: Pick<Database, "select">, feature: FeatureId, now: Date) {
  const owners = db.select({ community, ownerId: membership.id }).from(membership)
    .innerJoin(community, eq(community.id, membership.communityId))
    .where(eq(membership.role, "owner")).all();
  for (const { community: row, ownerId } of owners) {
    if (!featureEnabled(row, feature)) continue;
    try {
      const formatter = new Intl.DateTimeFormat("en-CA", { timeZone: row.timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
      yield { communityId: row.id, ownerId, timeZone: row.timeZone, day: formatter.format(now), formatter };
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
    }
  }
}
