import { and, eq, inArray, isNull } from "drizzle-orm";
import type { MemberLifecycleSource } from "#platform/api";
import { community, membership } from "#platform/api/schema";
import { meetupPhoto } from "#meetups/api/schema";
import { recordMeetupPhotoChange } from "./feed-changes.js";
import { chatFeedHead, chatPhoto, chatReadPosition } from "./schema.js";

const withdrawMeetupPhotos: MemberLifecycleSource["left"] = (tx, { communityId, membershipId }) => {
  const now = new Date();
  const publications = tx.update(meetupPhoto).set({ removedAt: now }).where(and(
    eq(meetupPhoto.communityId, communityId), eq(meetupPhoto.uploaderId, membershipId), isNull(meetupPhoto.removedAt),
  )).returning({ id: meetupPhoto.id }).all();
  tx.update(chatPhoto).set({ discardedAt: now }).where(and(
    eq(chatPhoto.communityId, communityId), eq(chatPhoto.uploaderId, membershipId), eq(chatPhoto.place, "meetup"), isNull(chatPhoto.discardedAt),
  )).run();
  for (const { id } of publications) recordMeetupPhotoChange(tx, communityId, id);
};

/**
 * What Chat keeps for a member's place in its feeds (decisions 16 and 31). A member who joins starts read at each feed's tail, and
 * under the community's "after joining" history rule that tail becomes their history floor for good. It runs whether or not Chat is
 * on, so the floors are right when Chat returns. Leaving or deletion withdraws gallery uploads and keeps report evidence.
 */
export const chatLifecycle: MemberLifecycleSource = {
  feature: "chat",
  joined(tx, { communityId, membershipId }) {
    const history = tx.select({ chatHistory: community.chatHistory }).from(community).where(eq(community.id, communityId)).get()?.chatHistory;
    const now = new Date();
    for (const feed of ["community", "announcements"] as const) {
      const sequence = tx.select({ sequence: chatFeedHead.messageHead }).from(chatFeedHead).where(and(
        eq(chatFeedHead.communityId, communityId), eq(chatFeedHead.feed, feed),
      )).get()?.sequence ?? 0;
      // The rule in force now is recorded for good: a floor at the current tail hides everything sent earlier.
      tx.insert(chatReadPosition).values({
        communityId, feed, memberId: membershipId, sequence, historyFloor: history === "after-join" ? sequence : null, updatedAt: now,
      }).run();
    }
  },
  suspended: () => undefined,
  left: withdrawMeetupPhotos,
  accountDeleted(tx, accountId) {
    const memberIds = tx.select({ id: membership.id }).from(membership).where(eq(membership.accountId, accountId));
    const now = new Date();
    tx.update(meetupPhoto).set({ removedAt: now }).where(and(inArray(meetupPhoto.uploaderId, memberIds), isNull(meetupPhoto.removedAt))).run();
    tx.update(chatPhoto).set({ discardedAt: now }).where(and(
      inArray(chatPhoto.uploaderId, memberIds), eq(chatPhoto.place, "meetup"), isNull(chatPhoto.discardedAt),
    )).run();
  },
  removed(tx, { communityId, membershipId }) {
    tx.delete(chatReadPosition).where(and(eq(chatReadPosition.communityId, communityId), eq(chatReadPosition.memberId, membershipId))).run();
    withdrawMeetupPhotos(tx, { communityId, membershipId });
  },
};
