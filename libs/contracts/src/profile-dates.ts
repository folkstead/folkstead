import { z } from "zod";
import { displayNameSchema } from "./community.js";

export const profileDateFormatSchema = z.enum(["month-day", "full-date"]);
export const profileDateSharingSchema = z.enum(["only-me", "selected-members", "member-chooses", "selected-or-community"]);
export type ProfileDateSharing = z.infer<typeof profileDateSharingSchema>;
export function allowsSelectedMembers(sharing: ProfileDateSharing) {
  return sharing === "selected-members" || sharing === "selected-or-community";
}
export function allowsCommunityMembers(sharing: ProfileDateSharing) {
  return sharing === "member-chooses" || sharing === "selected-or-community";
}
export const profileDateRecipientLimit = 200;
const stableIdSchema = z.uuid().toLowerCase();
const nameSchema = z.string().trim().min(1, "Enter a name.").max(60);
const revisionSchema = z.number().int().nonnegative();

const profileDateFieldSchema = z.strictObject({
  id: stableIdSchema,
  name: nameSchema,
  helpText: z.string().trim().max(300).default(""),
  format: profileDateFormatSchema,
  archived: z.boolean(),
  sharing: profileDateSharingSchema,
});

const subsectionSchema = z.strictObject({
  id: stableIdSchema,
  name: nameSchema,
  fieldIds: z.array(stableIdSchema),
});

/** Icons an owner can choose for a profile section, in picker order. A section without one shows the calendar. */
export const profileSectionIcons = [
  "calendar", "cake", "heart", "star", "gift", "home", "users", "graduation-cap",
  "briefcase", "plane", "sparkles", "leaf", "flag", "paw-print", "trophy", "info",
] as const;
export const profileSectionIconSchema = z.enum(profileSectionIcons);
export type ProfileSectionIcon = z.infer<typeof profileSectionIconSchema>;

const sectionSchema = subsectionSchema.extend({
  icon: profileSectionIconSchema.nullable().default(null),
  subsections: z.array(subsectionSchema),
});

const layoutSchema = z.strictObject({
  sections: z.array(sectionSchema),
});

export const profileDateSettingsSchema = z.strictObject({
  revision: revisionSchema,
  fields: z.array(profileDateFieldSchema),
  layout: layoutSchema,
});

export const updateProfileDateSettingsSchema = profileDateSettingsSchema
  .omit({ revision: true })
  .extend({
    layout: z.strictObject({ sections: z.array(sectionSchema).min(1, "Add at least one section.") }),
    expectedRevision: revisionSchema,
  });

const fullDateSchema = z.iso.date().refine((value) => !value.startsWith("0000-"));
const monthDaySchema = z.string().regex(/^\d{2}-\d{2}$/)
  .refine((value) => fullDateSchema.safeParse("2000-" + value).success);
const dateValueSchema = z.union([monthDaySchema, fullDateSchema]);

export function isProfileDateValue(format: ProfileDateFormat, value: string) {
  return (format === "month-day" ? monthDaySchema : fullDateSchema).safeParse(value).success;
}

const recipientSchema = z.strictObject({ membershipId: stableIdSchema, displayName: displayNameSchema });

const memberFieldSchema = profileDateFieldSchema.omit({ archived: true, sharing: true });
const savedEntrySchema = memberFieldSchema.extend({ value: dateValueSchema, version: revisionSchema });

export const selfProfileDatesSchema = z.strictObject({
  revision: revisionSchema,
  membershipId: stableIdSchema,
  displayName: displayNameSchema,
  fields: z.array(savedEntrySchema.extend({
    value: dateValueSchema.nullable(), shared: z.boolean(), sharing: profileDateSharingSchema,
    recipients: z.array(recipientSchema),
  })),
  layout: layoutSchema,
  inactiveEntries: z.array(savedEntrySchema),
});

export const sharedMemberProfileSchema = z.strictObject({
  displayName: displayNameSchema,
  isViewer: z.boolean(),
  fields: z.array(memberFieldSchema.omit({ helpText: true }).extend({
    value: dateValueSchema, audience: z.enum(["selected-members", "community-members"]),
  })),
  layout: layoutSchema,
});

export const deleteProfileDateEntrySchema = z.strictObject({
  expectedRevision: revisionSchema,
  expectedVersion: revisionSchema,
});

export const putProfileDateEntrySchema = deleteProfileDateEntrySchema.extend({
  value: dateValueSchema,
  shared: z.boolean().default(false),
  recipientIds: z.array(stableIdSchema).max(profileDateRecipientLimit).default([]),
}).refine((input) => !(input.shared && input.recipientIds.length > 0), {
  path: ["recipientIds"], message: "Choose Community Members or selected members, not both.",
});

export type ProfileDateFormat = z.infer<typeof profileDateFormatSchema>;
export type ProfileDateSettings = z.infer<typeof profileDateSettingsSchema>;
export type UpdateProfileDateSettings = z.infer<typeof updateProfileDateSettingsSchema>;
export type SelfProfileDates = z.infer<typeof selfProfileDatesSchema>;
export type SharedMemberProfile = z.infer<typeof sharedMemberProfileSchema>;
