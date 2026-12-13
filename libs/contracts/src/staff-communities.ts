import { z } from "zod";
import { featureAvailabilitySchema, featureIdSchema, featureLockSchema, planIdSchema } from "./features.js";

export const staffCommunitySummarySchema = z.strictObject({
  id: z.uuid(),
  name: z.string(),
  slug: z.string(),
  plan: z.string(),
  /** How many features have an availability other than "follow". */
  overrides: z.number().int().min(0),
});
export const staffCommunityListSchema = z.strictObject({ communities: z.array(staffCommunitySummarySchema) });

/** What staff set. A feature with no entry follows the plan. */
export const staffCommunityAccessSchema = z.strictObject({
  plan: planIdSchema,
  availability: z.partialRecord(featureIdSchema, featureAvailabilitySchema),
});
export const updateStaffCommunityAccessSchema = staffCommunityAccessSchema.extend({ expected: staffCommunityAccessSchema });

export const staffCommunityChangeSchema = z.strictObject({
  id: z.string(),
  at: z.iso.datetime(),
  by: z.string(),
  kind: z.enum(["plan", "availability"]),
  featureId: z.string().nullable(),
  from: z.string(),
  to: z.string(),
});

export const staffCommunityDetailSchema = z.strictObject({
  id: z.uuid(),
  name: z.string(),
  slug: z.string(),
  plan: z.string(),
  features: z.array(z.strictObject({ id: z.string(), availability: featureAvailabilitySchema, locked: featureLockSchema.optional() })),
  changes: z.array(staffCommunityChangeSchema),
});

export type StaffCommunitySummary = z.infer<typeof staffCommunitySummarySchema>;
export type StaffCommunityList = z.infer<typeof staffCommunityListSchema>;
export type StaffCommunityAccess = z.infer<typeof staffCommunityAccessSchema>;
export type UpdateStaffCommunityAccess = z.infer<typeof updateStaffCommunityAccessSchema>;
export type StaffCommunityChange = z.infer<typeof staffCommunityChangeSchema>;
export type StaffCommunityDetail = z.infer<typeof staffCommunityDetailSchema>;
