import { and, eq, or } from "drizzle-orm";
import type { MemberLifecycleSource } from "#platform/api";
import { chatPushEvent, communityPasswordReset, dailyCheckInOccurrence, notificationPreference, notificationPrompt, notificationTest, pushJob, quickInvitePushEvent, virtueCrewIdentity } from "../db/schema.js";

export const memberRemovalLifecycle: MemberLifecycleSource = {
  joined: () => undefined,
  suspended: () => undefined,
  left: () => undefined,
  accountDeleted: () => undefined,
  removed(tx, { communityId, membershipId }) {
    tx.delete(notificationPreference).where(eq(notificationPreference.membershipId, membershipId)).run();
    tx.delete(notificationPrompt).where(eq(notificationPrompt.memberId, membershipId)).run();
    for (const table of [pushJob, quickInvitePushEvent, chatPushEvent, notificationTest]) {
      tx.delete(table).where(and(eq(table.communityId, communityId), or(eq(table.actorId, membershipId), eq(table.recipientId, membershipId)))).run();
    }
    tx.delete(dailyCheckInOccurrence).where(and(eq(dailyCheckInOccurrence.communityId, communityId),
      eq(dailyCheckInOccurrence.recipientId, membershipId))).run();
    tx.delete(communityPasswordReset).where(and(eq(communityPasswordReset.communityId, communityId), or(
      eq(communityPasswordReset.actorId, membershipId), eq(communityPasswordReset.subjectId, membershipId),
    ))).run();
    // Retain the legacy history key and discard the private identity lookup fields.
    tx.update(virtueCrewIdentity).set({ emailKey: null, googleSubject: null }).where(and(
      eq(virtueCrewIdentity.communityId, communityId), eq(virtueCrewIdentity.membershipId, membershipId),
    )).run();
  },
};
