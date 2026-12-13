import { and, eq } from "drizzle-orm";
import type { Database } from "#platform/api";
import { meetupAttendanceSharing } from "./schema.js";

/** Whether this membership's name shows on the Meetups they attend. A missing row means shown. */
export function attendanceShown(db: Pick<Database, "select">, communityId: string, memberId: string) {
  const row = db.select({ shown: meetupAttendanceSharing.shown }).from(meetupAttendanceSharing).where(and(
    eq(meetupAttendanceSharing.communityId, communityId), eq(meetupAttendanceSharing.memberId, memberId),
  )).get();
  return row?.shown ?? true;
}
