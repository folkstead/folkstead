import { and, eq, inArray, or } from "drizzle-orm";
import type { MemberLifecycleSource } from "#platform/api";
import { expireAccountTimeSuggestions, expireMemberTimeSuggestions } from "./meetup-time-suggestions.js";
import { meetupAttendanceSharing, meetupChangeNotice, meetupRsvp, meetupWelcomeRequest } from "./schema.js";

export const meetupMemberLifecycle: MemberLifecycleSource = {
  feature: "meetups",
  joined: () => undefined,
  suspended(tx, { communityId, membershipId }) {
    expireMemberTimeSuggestions(tx, communityId, membershipId);
  },
  left(tx, { communityId, membershipId }) {
    expireMemberTimeSuggestions(tx, communityId, membershipId);
  },
  accountDeleted(tx, accountId) {
    expireAccountTimeSuggestions(tx, accountId);
  },
  blocked(tx, { communityId, blockerId, blockedId }) {
    tx.update(meetupWelcomeRequest).set({ status: "ended" }).where(and(
      eq(meetupWelcomeRequest.communityId, communityId),
      inArray(meetupWelcomeRequest.status, ["pending", "accepted"]),
      or(
        and(eq(meetupWelcomeRequest.requesterId, blockerId), eq(meetupWelcomeRequest.volunteerId, blockedId)),
        and(eq(meetupWelcomeRequest.requesterId, blockedId), eq(meetupWelcomeRequest.volunteerId, blockerId)),
      ),
    )).run();
  },
  removed(tx, { communityId, membershipId }) {
    expireMemberTimeSuggestions(tx, communityId, membershipId);
    for (const table of [meetupAttendanceSharing, meetupChangeNotice]) {
      tx.delete(table).where(and(eq(table.communityId, communityId), eq(table.memberId, membershipId))).run();
    }
    tx.update(meetupRsvp).set({ chatNoticeDueAt: null, nameSharedWith: null })
      .where(and(eq(meetupRsvp.communityId, communityId), eq(meetupRsvp.memberId, membershipId))).run();
    // Names volunteered to a departing organizer do not return if they rejoin.
    tx.update(meetupRsvp).set({ nameSharedWith: null })
      .where(and(eq(meetupRsvp.communityId, communityId), eq(meetupRsvp.nameSharedWith, membershipId))).run();
    // The existing access trigger ends private welcomes. Ordinary Meetups and replies keep their history.
  },
};
