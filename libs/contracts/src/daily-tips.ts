import { z } from "zod";

export const dailyTipLimit = 30;
export const dailyTipLength = 400;
const dailyTipTextSchema = z.string().trim().min(1).max(dailyTipLength).regex(/^[^\r\n]+$/);
const revisionSchema = z.int().nonnegative();
export const dailyTipListSchema = z.strictObject({ tips: z.array(dailyTipTextSchema).max(dailyTipLimit) });
export const dailyTipSettingsSchema = dailyTipListSchema.extend({ revision: revisionSchema });
export const saveDailyTipsSchema = dailyTipListSchema.extend({ expectedRevision: revisionSchema });
export type DailyTipSettings = z.infer<typeof dailyTipSettingsSchema>;
export type SaveDailyTips = z.infer<typeof saveDailyTipsSchema>;
