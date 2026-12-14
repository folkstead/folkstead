import { z } from "zod";

export const activityRetentionDays = 90;
export const activityPageSize = 50;
export const activityKinds = [
  "member-joined", "name-changed", "photo-changed", "admin-granted", "admin-revoked",
  "member-suspended", "member-restored", "member-removed", "message-removed", "announcement-removed",
  "meetup-cancelled", "meetup-removed", "meetup-photo-removed",
  "password-reset-link-issued",
] as const;

const activityCursor = z.string().regex(/^\d{1,15}\.[1-9]\d{0,14}$/);
export const activitySearchSchema = z.strictObject({
  name: z.string().trim().max(60).optional(),
  before: activityCursor.optional(),
});
export type ActivitySearch = z.infer<typeof activitySearchSchema>;

const activityEntrySchema = z.strictObject({
  id: z.string(),
  kind: z.enum(activityKinds),
  createdAt: z.iso.datetime(),
  actorName: z.string(),
  subjectName: z.string(),
  self: z.boolean(),
  previousName: z.string().nullable(),
  reason: z.string().max(500).nullable(),
});
export const activityPageSchema = z.strictObject({ items: z.array(activityEntrySchema), nextCursor: activityCursor.nullable() });
export type ActivityEntry = z.infer<typeof activityEntrySchema>;
export type ActivityPage = z.infer<typeof activityPageSchema>;
