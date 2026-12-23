import { z } from "zod";
import { communityTimeZoneSchema } from "#contracts/community";
import { durationSchema } from "#contracts/meetup";

export const usualDays = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export const usualParts = ["morning", "afternoon", "evening"] as const;
export const usualDaySchema = z.enum(usualDays);
export const usualPartSchema = z.enum(usualParts);
export type UsualDay = z.infer<typeof usualDaySchema>;
export type UsualPart = z.infer<typeof usualPartSchema>;

export const usualTimeSlotSchema = z.strictObject({ day: usualDaySchema, part: usualPartSchema });
export type UsualTimeSlot = z.infer<typeof usualTimeSlotSchema>;

export const usualTimeSlotsSchema = z.array(usualTimeSlotSchema).max(usualDays.length * usualParts.length)
  .refine((slots) => new Set(slots.map(({ day, part }) => day + ":" + part)).size === slots.length, "Choose each time once.");

/** The device's zone rides along so the Available to call badge can follow the member's own day parts. It is never returned. */
export const saveUsualTimesSchema = z.strictObject({ slots: usualTimeSlotsSchema, timeZone: communityTimeZoneSchema.optional() });
export type SaveUsualTimes = z.infer<typeof saveUsualTimesSchema>;

export const usualTimesReminderSchema = z.enum(["setup", "confirm"]);
export type UsualTimesReminder = z.infer<typeof usualTimesReminderSchema>;
export const selfUsualTimesSchema = z.strictObject({ slots: usualTimeSlotsSchema, reminder: usualTimesReminderSchema.nullable() });
export type SelfUsualTimes = z.infer<typeof selfUsualTimesSchema>;

export const suggestedTimesLimit = 5;
export const suggestedTimesSchema = z.strictObject({
  membersTotal: z.int().nonnegative(),
  membersShared: z.int().nonnegative(),
  suggestions: z.array(z.strictObject({ day: usualDaySchema, part: usualPartSchema, suits: z.int().positive() })).max(suggestedTimesLimit),
});
export type SuggestedTimes = z.infer<typeof suggestedTimesSchema>;

export const usualWindowSchema = z.strictObject({ startAt: z.iso.datetime(), durationMinutes: durationSchema });
export const windowFitSchema = z.strictObject({
  membersTotal: z.int().nonnegative(),
  membersShared: z.int().nonnegative(),
  membersKnown: z.int().nonnegative(),
  suits: z.int().nonnegative(),
}).refine(({ membersTotal, membersShared, membersKnown, suits }) =>
  suits <= membersKnown && membersKnown <= membersShared && membersShared <= membersTotal);
export type WindowFit = z.infer<typeof windowFitSchema>;

export const usualPartAt = (hour: number): UsualPart => hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening";

/** Local start filled in when a suggested time is used, shared by the web app and its tests. */
export const usualPartDefaultStart = { morning: "10:00", afternoon: "14:00", evening: "18:30" } as const;

export const availableToCallSettingSchema = z.strictObject({ on: z.boolean(), hasUsualTimes: z.boolean() });
export type AvailableToCallSetting = z.infer<typeof availableToCallSettingSchema>;
export const saveAvailableToCallSchema = z.strictObject({ on: z.boolean(), timeZone: communityTimeZoneSchema.optional() });
export type SaveAvailableToCall = z.infer<typeof saveAvailableToCallSchema>;
