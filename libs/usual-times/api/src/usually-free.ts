import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { usualTimeSlotsSchema } from "#usual-times/contracts";
import type { UsualTimeSlot } from "#usual-times/contracts";
import type { Database } from "#platform/api";
import { membership } from "#platform/api/schema";
import { usualSlotReader } from "./available-to-call.js";
import { accountUsualTimes } from "./schema.js";

const minuteMs = 60_000;
// Every current zone's offset is a whole number of quarter hours, so each local noon, 5 pm, and midnight is one of these instants.
const stepMs = 15 * minuteMs;
const cell = ({ day, part }: UsualTimeSlot) => day + ":" + part;

export interface UsualTimesWindow {
  startAt: Date;
  durationMinutes: number;
}

/** Every usual-times cell the window touches in the zone, or none for an invalid zone. The end is exclusive: 11 to noon is a morning. */
export function usualCellsIn({ startAt, durationMinutes }: UsualTimesWindow, timeZone: string) {
  const start = startAt.getTime();
  const end = start + durationMinutes * minuteMs;
  const cells = new Set<string>();
  const slotAt = usualSlotReader(timeZone);
  for (let at = start; at < end; at = (Math.floor(at / stepMs) + 1) * stepMs) {
    const slot = slotAt(new Date(at));
    if (slot === null) return new Set<string>();
    cells.add(cell(slot));
  }
  return cells;
}

/**
 * The given members of one community whose saved usual times cover the whole window, each read in the member's own saved zone.
 * A member without a saved zone, or without every day part the window touches, is left out. Reads through the caller's
 * transaction. Callers must never tell anyone but the member why they matched.
 */
export function usuallyFreeMembers(
  db: Pick<Database, "select">, communityId: string, membershipIds: readonly string[], window: UsualTimesWindow,
): ReadonlySet<string> {
  if (membershipIds.length === 0) return new Set();
  const rows = db.select({ id: membership.id, slots: accountUsualTimes.slots, timeZone: accountUsualTimes.timeZone }).from(membership)
    .innerJoin(accountUsualTimes, eq(accountUsualTimes.accountId, membership.accountId))
    .where(and(eq(membership.communityId, communityId), inArray(membership.id, [...membershipIds]), isNotNull(accountUsualTimes.timeZone))).all();
  return matchUsualWindow(rows, window).free;
}

/** Both reply carry-over and anonymous counts use the same test for a complete match. */
export function matchUsualWindow(
  rows: readonly { id: string; slots: string | null; timeZone: string | null }[], window: UsualTimesWindow,
) {
  let membersShared = 0;
  let membersKnown = 0;
  const cellsByZone = new Map<string, ReadonlySet<string>>();
  const free = new Set<string>();
  for (const { id, slots, timeZone } of rows) {
    if (slots === null) continue;
    const saved = new Set(usualTimeSlotsSchema.parse(JSON.parse(slots)).map(cell));
    if (!saved.size) continue;
    membersShared += 1;
    if (timeZone === null) continue;
    const touched = cellsByZone.get(timeZone) ?? usualCellsIn(window, timeZone);
    cellsByZone.set(timeZone, touched);
    if (!touched.size) continue;
    membersKnown += 1;
    if ([...touched].every((part) => saved.has(part))) free.add(id);
  }
  return { free, membersShared, membersKnown };
}
