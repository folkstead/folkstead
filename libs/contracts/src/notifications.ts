import { z } from "zod";
import type { ChatEmoji, ChatFeed } from "./chat.js";
import { communityThemes, communityTimeZoneSchema } from "./community.js";
import { isNotificationPath } from "./notification-path.js";

export const notificationDetails = ["full", "names", "private"] as const;
export const notificationDetailSchema = z.enum(notificationDetails);
export type NotificationDetail = z.infer<typeof notificationDetailSchema>;

export function effectiveNotificationDetail(choice: NotificationDetail, limit: NotificationDetail): NotificationDetail {
  return notificationDetails.indexOf(choice) < notificationDetails.indexOf(limit) ? limit : choice;
}

export const notificationLimitSchema = z.strictObject({ limit: notificationDetailSchema });
export const notificationPreferencesSchema = notificationLimitSchema.extend({
  detail: notificationDetailSchema,
  muted: z.boolean(),
  chatMuted: z.boolean().default(false),
  announcementsMuted: z.boolean().default(false),
});
export const notificationPreferencesUpdateSchema = z.strictObject({
  detail: notificationDetailSchema.optional(),
  muted: z.boolean().optional(),
  chatMuted: z.boolean().optional(),
  announcementsMuted: z.boolean().optional(),
}).refine((change) => Object.values(change).some((value) => value !== undefined));

export const notificationCommunitySchema = notificationPreferencesSchema.extend({
  id: z.uuid(),
  name: z.string(),
  theme: z.enum(communityThemes),
  dailyCheckIns: z.boolean().default(false),
});
export const notificationSettingsSchema = z.object({
  communities: z.array(notificationCommunitySchema),
  deviceAlerts: z.enum(["available", "hosted-demo", "unavailable"]),
});
export type NotificationCommunity = z.infer<typeof notificationCommunitySchema>;
export type NotificationPreferencesUpdate = z.infer<typeof notificationPreferencesUpdateSchema>;

export const notificationEndpointSchema = z.strictObject({ endpoint: z.string().min(1).max(4096) });
export const notificationDeviceStatusInputSchema = notificationEndpointSchema.extend({ timeZone: communityTimeZoneSchema.optional() });
export const notificationClockSchema = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
export const checkInTimesSchema = z.tuple([notificationClockSchema, notificationClockSchema]).refine(([first, second]) => first !== second);
export const dailyCheckInTitleLimit = 80;
export const dailyCheckInMessageLimit = 160;
export const dailyCheckInSchema = z.strictObject({
  enabled: z.boolean(),
  title: z.string().trim().min(1).max(dailyCheckInTitleLimit).regex(/^[^\r\n]+$/),
  message: z.string().trim().min(1).max(dailyCheckInMessageLimit),
});
export type CheckInTimes = z.infer<typeof checkInTimesSchema>;
export type DailyCheckIn = z.infer<typeof dailyCheckInSchema>;
export const chatPushCategories = ["community-chat", "announcements", "reaction"] as const;
export type ChatPushCategory = typeof chatPushCategories[number];
export type ChatNotificationPlace = ChatFeed | "direct";
export interface ReactionPushReference {
  place: ChatNotificationPlace;
  communityId: string;
  messageId: string;
  recipientId: string;
  actorId: string;
  emoji: ChatEmoji;
}
export const importedMessageFingerprint = "synthetic-import";
export const meetupNotificationCategories = ["meetupInvitations", "meetupChanges", "meetupReplies", "meetupReminders"] as const;
export type MeetupNotificationCategory = typeof meetupNotificationCategories[number];
export const meetupReminderLeadTimes = [15, 30, 60] as const;
export const defaultMeetupReminderMinutes = 60 as const;
const meetupReminderMinutesSchema = z.literal(meetupReminderLeadTimes);
export type MeetupReminderMinutes = z.infer<typeof meetupReminderMinutesSchema>;

export const notificationCategoriesSchema = z.strictObject({
  directMessages: z.boolean(),
  quickInvites: z.boolean(),
  communityChat: z.boolean().default(false),
  announcements: z.boolean().default(false),
  reactions: z.boolean().default(false),
  meetupInvitations: z.boolean().default(false),
  meetupChanges: z.boolean().default(false),
  meetupReplies: z.boolean().default(false),
  meetupReminders: z.boolean().default(false),
});
export const notificationDeviceCategoriesSchema = notificationCategoriesSchema.extend({
  meetupReminderMinutes: meetupReminderMinutesSchema.default(defaultMeetupReminderMinutes),
});
export type NotificationCategories = z.infer<typeof notificationCategoriesSchema>;
export const noNotificationCategories: NotificationCategories = {
  directMessages: false, quickInvites: false, communityChat: false, announcements: false, reactions: false,
  meetupInvitations: false, meetupChanges: false, meetupReplies: false, meetupReminders: false,
};
export const notificationSubscriptionSchema = notificationDeviceStatusInputSchema.extend({
  // Older clients omit new categories. An omitted category leaves its saved value alone.
  categories: z.strictObject({
    directMessages: z.boolean(),
    quickInvites: z.boolean(),
    communityChat: z.boolean().optional(),
    announcements: z.boolean().optional(),
    reactions: z.boolean().optional(),
    meetupInvitations: z.boolean().optional(),
    meetupChanges: z.boolean().optional(),
    meetupReplies: z.boolean().optional(),
    meetupReminders: z.boolean().optional(),
  }).optional(),
  checkInTimes: checkInTimesSchema.nullable().optional(),
  meetupReminderMinutes: meetupReminderMinutesSchema.optional(),
  expirationTime: z.number().int().positive().max(8.64e15).nullish(),
  keys: z.strictObject({ p256dh: z.string().regex(/^[\w-]{87}$/), auth: z.string().regex(/^[\w-]{22}$/) }),
});
export const notificationDeviceSchema = z.object({ on: z.boolean() });
const quietHoursSchema = z.strictObject({ from: notificationClockSchema, until: notificationClockSchema })
  .refine(({ from, until }) => from !== until);
export const notificationTimingSchema = z.object({ quietHours: quietHoursSchema.nullable(), pausedUntil: z.iso.datetime().nullable() });
export const notificationDeviceStatusSchema = z.discriminatedUnion("on", [
  z.object({ on: z.literal(false) }),
  z.object({ on: z.literal(true), timing: notificationTimingSchema, checkInTimes: checkInTimesSchema.nullable().default(null) }),
]);
export const notificationTimingUpdateSchema = notificationEndpointSchema.extend({
  timeZone: communityTimeZoneSchema,
  quietHours: quietHoursSchema.nullable().optional(),
  pauseHours: z.union([z.literal(1), z.literal(24), z.null()]).optional(),
}).refine(({ quietHours, pauseHours }) => (quietHours === undefined) !== (pauseHours === undefined));
export const notificationLookupSchema = z.strictObject({
  timingRevision: z.string().regex(/^(0|[1-9]\d*)$/).transform(Number).pipe(z.int().nonnegative()).optional(),
  timeZone: communityTimeZoneSchema.optional(),
  intent: z.enum(["display", "open"]).optional(),
});
export type NotificationTiming = z.infer<typeof notificationTimingSchema>;
export type NotificationTimingUpdate = z.infer<typeof notificationTimingUpdateSchema>;
export type NotificationDeviceStatus = z.infer<typeof notificationDeviceStatusSchema>;
export const notificationKeySchema = z.object({ publicKey: z.string() });
export const notificationFocusSchema = notificationEndpointSchema.extend({
  tabId: z.uuid(),
  revision: z.number().int().nonnegative(),
  path: z.string().max(350).refine(isNotificationPath).nullable(),
});
export type NotificationSubscription = z.infer<typeof notificationSubscriptionSchema>;

export const notificationPromptSchema = z.object({ show: z.boolean() });
export const notificationReachabilitySchema = z.object({
  availability: z.enum(["synthetic", "available", "hosted-demo", "unavailable"]),
  members: z.array(z.object({ id: z.uuid(), name: z.string() })),
});
export const notificationTestInputSchema = z.strictObject({ memberId: z.uuid() });
export const notificationTestResultSchema = z.object({ status: z.enum(["queued", "recent", "unreachable"]) });
