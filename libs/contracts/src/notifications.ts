import { z } from "zod";
import { communityThemes } from "./community.js";
import { isDirectNotificationPath } from "./notification-path.js";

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
});
export const notificationPreferencesUpdateSchema = z.strictObject({
  detail: notificationDetailSchema.optional(),
  muted: z.boolean().optional(),
}).refine(({ detail, muted }) => detail !== undefined || muted !== undefined);

export const notificationCommunitySchema = notificationPreferencesSchema.extend({
  id: z.uuid(),
  name: z.string(),
  theme: z.enum(communityThemes),
});
export const notificationSettingsSchema = z.object({
  communities: z.array(notificationCommunitySchema),
  deviceAlerts: z.enum(["available", "hosted-demo", "unavailable"]),
});
export type NotificationCommunity = z.infer<typeof notificationCommunitySchema>;
export type NotificationPreferencesUpdate = z.infer<typeof notificationPreferencesUpdateSchema>;

export const notificationEndpointSchema = z.strictObject({ endpoint: z.string().min(1).max(4096) });
export const notificationSubscriptionSchema = notificationEndpointSchema.extend({
  expirationTime: z.number().int().positive().max(8.64e15).nullish(),
  keys: z.strictObject({ p256dh: z.string().regex(/^[\w-]{87}$/), auth: z.string().regex(/^[\w-]{22}$/) }),
});
export const notificationDeviceSchema = z.object({ on: z.boolean() });
export const notificationKeySchema = z.object({ publicKey: z.string() });
export const notificationFocusSchema = notificationEndpointSchema.extend({
  tabId: z.uuid(),
  revision: z.number().int().nonnegative(),
  path: z.string().max(350).refine(isDirectNotificationPath).nullable(),
});
export type NotificationSubscription = z.infer<typeof notificationSubscriptionSchema>;
