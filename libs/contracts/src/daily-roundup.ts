import { z } from "zod";
import { quickInvitePreviewSchema } from "./quick-invite.js";

export const defaultRoundupHour = 8;
export const roundupHourSchema = z.int().min(0).max(23);
export const dailyRoundupSettingsSchema = z.strictObject({ hour: roundupHourSchema, revision: z.int().nonnegative() });
export const saveDailyRoundupSchema = z.strictObject({ hour: roundupHourSchema, expectedRevision: z.int().nonnegative() });

export const dailyRoundupNoticeSchema = z.object({
  kind: z.literal("daily-roundup"),
  date: z.iso.date(),
  timeZone: z.string(),
  endsAt: z.iso.datetime(),
  meetups: z.array(z.object({
    id: z.uuid(), title: z.string(), startAt: z.iso.datetime(), location: z.string(),
    status: z.enum(["proposed", "confirmed"]),
  })),
  quickInvites: z.array(quickInvitePreviewSchema.pick({ id: true, title: true, startAt: true }).extend({
    mode: quickInvitePreviewSchema.shape.mode.nullable(), place: z.string().nullable(), address: z.string().nullable(),
  })),
  idea: z.object({ id: z.uuid(), title: z.string() }).nullable(),
});

export type DailyRoundupNotice = z.infer<typeof dailyRoundupNoticeSchema>;
export type DailyRoundupSettings = z.infer<typeof dailyRoundupSettingsSchema>;
export type SaveDailyRoundup = z.infer<typeof saveDailyRoundupSchema>;
