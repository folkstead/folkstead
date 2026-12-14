import { and, eq } from "drizzle-orm";
import type { MemberLifecycleSource } from "#platform/api";
import { meetupAttendanceSharing, meetupChangeNotice, meetupRsvp } from "./schema.js";

export const meetupMemberLifecycle: MemberLifecycleSource = {
  feature: "meetups",
  joined: () => undefined,
  suspended: () => undefined,
  left: () => undefined,
  accountDeleted: () => undefined,
  removed(tx, { communityId, membershipId }) {
    for (const table of [meetupAttendanceSharing, meetupChangeNotice]) {
      tx.delete(table).where(and(eq(table.communityId, communityId), eq(table.memberId, membershipId))).run();
    }
    tx.update(meetupRsvp).set({ chatNoticeDueAt: null })
      .where(and(eq(meetupRsvp.communityId, communityId), eq(meetupRsvp.memberId, membershipId))).run();
    // The existing access trigger ends private welcomes. Ordinary Meetups and replies keep their history.
  },
};
