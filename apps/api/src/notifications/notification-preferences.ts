import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import { and, eq, inArray } from "drizzle-orm";
import type { ChatFeed } from "#contracts/chat";
import { effectiveNotificationDetail } from "#contracts/notifications";
import type { DailyCheckIn, NotificationDetail, NotificationPreferencesUpdate } from "#contracts/notifications";
import { DATABASE, MembershipGuard } from "#platform/api";
import type { Database } from "#platform/api";
import { activeCommunityAccount } from "#platform/api";
import { community, membership, user } from "#platform/api/schema";
import { chatPushEvent, dailyCheckIn, notificationLimit, notificationPreference, notificationTest } from "../db/schema/notifications.js";
import { deleteChatEvents } from "./chat-push-events.js";

@Injectable()
export class NotificationPreferences {
  constructor(@Inject(DATABASE) private readonly db: Database, @Inject(MembershipGuard) private readonly access: MembershipGuard) {}

  list(accountId: string) {
    return this.db.select({ id: community.id, name: community.name, theme: community.theme,
      limit: notificationLimit.detail, detail: notificationPreference.detail, muted: notificationPreference.muted,
      chatMuted: notificationPreference.chatMuted, announcementsMuted: notificationPreference.announcementsMuted,
      checkInEnabledSince: dailyCheckIn.enabledSince })
      .from(membership).innerJoin(community, eq(community.id, membership.communityId))
      .innerJoin(user, eq(user.id, membership.accountId))
      .leftJoin(notificationLimit, eq(notificationLimit.communityId, community.id))
      .leftJoin(notificationPreference, eq(notificationPreference.membershipId, membership.id))
      .leftJoin(dailyCheckIn, eq(dailyCheckIn.communityId, community.id))
      .where(activeCommunityAccount(accountId)).orderBy(community.name, community.id).all()
      .map(({ checkInEnabledSince, ...row }) => ({ ...row, dailyCheckIns: checkInEnabledSince !== null, limit: row.limit ?? "full", detail: row.detail ?? "full", muted: row.muted ?? false,
        chatMuted: row.chatMuted ?? false, announcementsMuted: row.announcementsMuted ?? false }));
  }

  checkIn(accountId: string, communityId: string): DailyCheckIn {
    this.access.require(accountId, communityId, "owner");
    const row = this.db.select().from(dailyCheckIn).where(eq(dailyCheckIn.communityId, communityId)).get();
    return row ? { enabled: row.enabledSince !== null, title: row.title, message: row.message }
      : { enabled: false, title: "Daily check-in", message: "Take a moment to check in with your community." };
  }

  setCheckIn(accountId: string, communityId: string, { enabled, title, message }: DailyCheckIn) {
    return this.db.transaction((tx) => {
      this.access.require(accountId, communityId, "owner");
      const previous = tx.select({ enabledSince: dailyCheckIn.enabledSince }).from(dailyCheckIn)
        .where(eq(dailyCheckIn.communityId, communityId)).get();
      const enabledSince = enabled ? previous?.enabledSince ?? new Date() : null;
      const change = { enabledSince, title, message };
      tx.insert(dailyCheckIn).values({ communityId, ...change })
        .onConflictDoUpdate({ target: dailyCheckIn.communityId, set: change }).run();
      return { enabled, title, message };
    }, { behavior: "immediate" });
  }

  limit(accountId: string, communityId: string) {
    this.access.require(accountId, communityId, "owner");
    return { limit: this.readLimit(communityId) };
  }

  setLimit(accountId: string, communityId: string, limit: NotificationDetail) {
    return this.db.transaction((tx) => {
      this.access.require(accountId, communityId, "owner");
      tx.insert(notificationLimit).values({ communityId, detail: limit })
        .onConflictDoUpdate({ target: notificationLimit.communityId, set: { detail: limit } }).run();
      return { limit };
    }, { behavior: "immediate" });
  }

  read(accountId: string, communityId: string) {
    const { membership: member } = this.access.require(accountId, communityId);
    return this.readPreferences(communityId, member.id);
  }

  set(accountId: string, communityId: string, change: NotificationPreferencesUpdate) {
    return this.db.transaction((tx) => {
      const { membership: member } = this.access.require(accountId, communityId);
      const before = this.readPreferences(communityId, member.id);
      if (change.detail !== undefined && effectiveNotificationDetail(change.detail, before.limit) !== change.detail) {
        throw new BadRequestException({ code: "NOTIFICATION_DETAIL_LIMIT" });
      }
      const detail = change.detail ?? before.detail;
      const muted = change.muted ?? before.muted;
      const chatMuted = change.chatMuted ?? before.chatMuted;
      const announcementsMuted = change.announcementsMuted ?? before.announcementsMuted;
      const saved = { detail, muted, chatMuted, announcementsMuted };
      tx.insert(notificationPreference).values({ membershipId: member.id, ...saved })
        .onConflictDoUpdate({ target: notificationPreference.membershipId, set: saved }).run();
      const mutedFeeds: ChatFeed[] = [];
      if (chatMuted) mutedFeeds.push("community");
      if (announcementsMuted) mutedFeeds.push("announcements");
      const recipient = eq(chatPushEvent.recipientId, member.id);
      if (muted) {
        deleteChatEvents(tx, recipient);
        tx.update(notificationTest).set({ deviceId: null }).where(eq(notificationTest.recipientId, member.id)).run();
      } else if (mutedFeeds.length) deleteChatEvents(tx, recipient, inArray(chatPushEvent.place, mutedFeeds));
      return { ...saved, limit: before.limit };
    }, { behavior: "immediate" });
  }

  private readLimit(communityId: string) {
    return this.db.select({ detail: notificationLimit.detail }).from(notificationLimit)
      .where(eq(notificationLimit.communityId, communityId)).get()?.detail ?? "full";
  }

  private readPreferences(communityId: string, membershipId: string) {
    const row = this.db.select({ detail: notificationPreference.detail, muted: notificationPreference.muted,
      chatMuted: notificationPreference.chatMuted, announcementsMuted: notificationPreference.announcementsMuted })
      .from(notificationPreference).innerJoin(membership, eq(membership.id, notificationPreference.membershipId))
      .where(and(eq(membership.communityId, communityId), eq(membership.id, membershipId))).get();
    return { limit: this.readLimit(communityId), detail: row?.detail ?? "full", muted: row?.muted ?? false,
      chatMuted: row?.chatMuted ?? false, announcementsMuted: row?.announcementsMuted ?? false };
  }
}
