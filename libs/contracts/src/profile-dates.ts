import { z } from "zod";
import { displayNameSchema } from "./community.js";

export const profileDateFormatSchema = z.enum(["month-day", "full-date"]);
export const profileDateModeSchema = z.enum(["off", "private-only", "member-controlled"]);
const stableIdSchema = z.uuid().toLowerCase();
const nameSchema = z.string().trim().min(1).max(60);
const revisionSchema = z.number().int().nonnegative();

const profileDateFieldSchema = z.strictObject({
  id: stableIdSchema,
  name: nameSchema,
  helpText: z.string().trim().max(300).default(""),
  format: profileDateFormatSchema,
  archived: z.boolean(),
});

const subsectionSchema = z.strictObject({
  id: stableIdSchema,
  name: nameSchema,
  fieldIds: z.array(stableIdSchema),
});
const sectionSchema = subsectionSchema.extend({ subsections: z.array(subsectionSchema) });

const layoutSchema = z.strictObject({
  fieldIds: z.array(stableIdSchema),
  sections: z.array(sectionSchema),
});

export const profileDateSettingsSchema = z.strictObject({
  mode: profileDateModeSchema,
  revision: revisionSchema,
  fields: z.array(profileDateFieldSchema),
  layout: layoutSchema,
});

export const updateProfileDateSettingsSchema = profileDateSettingsSchema
  .omit({ revision: true })
  .extend({ expectedRevision: revisionSchema });

const fullDateSchema = z.iso.date().refine((value) => !value.startsWith("0000-"));
const monthDaySchema = z.string().regex(/^\d{2}-\d{2}$/)
  .refine((value) => fullDateSchema.safeParse("2000-" + value).success);
const dateValueSchema = z.union([monthDaySchema, fullDateSchema]);

export function isProfileDateValue(format: ProfileDateFormat, value: string) {
  return (format === "month-day" ? monthDaySchema : fullDateSchema).safeParse(value).success;
}

const memberFieldSchema = profileDateFieldSchema.omit({ archived: true });
const savedEntrySchema = memberFieldSchema.extend({ value: dateValueSchema, version: revisionSchema });

export const selfProfileDatesSchema = z.strictObject({
  mode: profileDateModeSchema,
  revision: revisionSchema,
  membershipId: stableIdSchema,
  displayName: displayNameSchema,
  fields: z.array(savedEntrySchema.extend({ value: dateValueSchema.nullable(), shared: z.boolean() })),
  layout: layoutSchema,
  inactiveEntries: z.array(savedEntrySchema),
});

export const sharedMemberProfileSchema = z.strictObject({
  displayName: displayNameSchema,
  fields: z.array(memberFieldSchema.omit({ helpText: true }).extend({ value: dateValueSchema })),
  layout: layoutSchema,
});

export const deleteProfileDateEntrySchema = z.strictObject({
  expectedRevision: revisionSchema,
  expectedVersion: revisionSchema,
});

export const putProfileDateEntrySchema = deleteProfileDateEntrySchema.extend({
  value: dateValueSchema,
  shared: z.boolean().default(false),
});

export type ProfileDateFormat = z.infer<typeof profileDateFormatSchema>;
export type ProfileDateMode = z.infer<typeof profileDateModeSchema>;
export type ProfileDateSettings = z.infer<typeof profileDateSettingsSchema>;
export type UpdateProfileDateSettings = z.infer<typeof updateProfileDateSettingsSchema>;
export type SelfProfileDates = z.infer<typeof selfProfileDatesSchema>;
export type SharedMemberProfile = z.infer<typeof sharedMemberProfileSchema>;
