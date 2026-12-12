import { z } from "zod";
import { displayNameSchema } from "./community.js";

export const profileDateFormatSchema = z.enum(["month-day", "full-date"]);
export const profileDateSharingSchema = z.enum(["only-me", "selected-members", "member-chooses", "selected-or-community"]);
export type ProfileDateSharing = z.infer<typeof profileDateSharingSchema>;
const communityVisibleSchema = z.literal("community-visible");
export type ProfileFieldSharing = ProfileDateSharing | z.infer<typeof communityVisibleSchema>;
export function allowsSelectedMembers(sharing: ProfileFieldSharing) {
  return sharing === "selected-members" || sharing === "selected-or-community";
}
export function allowsCommunityMembers(sharing: ProfileFieldSharing) {
  return sharing === "member-chooses" || sharing === "selected-or-community" || sharing === "community-visible";
}
export const profileDateRecipientLimit = 200;
const stableIdSchema = z.uuid().toLowerCase();
const nameSchema = z.string().trim().min(1, "Enter a name.").max(60);
const revisionSchema = z.number().int().nonnegative();

export const profileChoiceOptionLimit = 20;
/** Normalised form used to compare option labels for uniqueness. */
export function comparableOptionLabel(label: string) {
  return label.trim().replace(/\s+/g, " ").normalize("NFKC").toLocaleLowerCase("en");
}
const optionLabelSchema = z.string().trim().min(1, "Enter a label for each option.").max(60);
const choiceOptionSchema = z.strictObject({ id: stableIdSchema, label: optionLabelSchema });
const choiceOptionsSchema = z.array(choiceOptionSchema).min(1, "Add at least one option.").max(profileChoiceOptionLimit)
  .refine((options) => new Set(options.map(({ label }) => comparableOptionLabel(label))).size === options.length,
    "Use a different label for each option.");

const fieldBase = {
  id: stableIdSchema,
  name: nameSchema,
  helpText: z.string().trim().max(300).default(""),
  archived: z.boolean(),
};
const dateFieldSchema = z.strictObject({
  ...fieldBase, type: z.literal("date"), format: profileDateFormatSchema, sharing: profileDateSharingSchema,
});
const choiceFieldSchema = z.strictObject({
  ...fieldBase, type: z.literal("choice"), sharing: communityVisibleSchema, options: choiceOptionsSchema,
});
const profileFieldSchema = z.discriminatedUnion("type", [dateFieldSchema, choiceFieldSchema]);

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
  fields: z.array(profileFieldSchema),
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

const memberDateFieldSchema = dateFieldSchema.omit({ archived: true, sharing: true });
const savedEntrySchema = memberDateFieldSchema.extend({ value: dateValueSchema, version: revisionSchema });
const selfDateFieldSchema = savedEntrySchema.extend({
  value: dateValueSchema.nullable(), shared: z.boolean(), sharing: profileDateSharingSchema,
  recipients: z.array(recipientSchema),
});
const selfChoiceFieldSchema = choiceFieldSchema.omit({ archived: true }).extend({
  selectedOptionIds: z.array(stableIdSchema), shared: z.boolean(), version: revisionSchema,
});
const inactiveChoiceSchema = z.strictObject({
  id: stableIdSchema, name: nameSchema, helpText: fieldBase.helpText, type: z.literal("choice"),
  choices: z.array(optionLabelSchema).min(1), version: revisionSchema,
});

export const selfProfileDatesSchema = z.strictObject({
  revision: revisionSchema,
  membershipId: stableIdSchema,
  displayName: displayNameSchema,
  fields: z.array(z.discriminatedUnion("type", [selfDateFieldSchema, selfChoiceFieldSchema])),
  layout: layoutSchema,
  inactiveEntries: z.array(z.discriminatedUnion("type", [savedEntrySchema, inactiveChoiceSchema])),
});

export const sharedMemberProfileSchema = z.strictObject({
  displayName: displayNameSchema,
  isViewer: z.boolean(),
  fields: z.array(z.discriminatedUnion("type", [
    memberDateFieldSchema.omit({ helpText: true }).extend({
      value: dateValueSchema, audience: z.enum(["selected-members", "community-members"]),
    }),
    z.strictObject({
      id: stableIdSchema, name: nameSchema, type: z.literal("choice"),
      choices: z.array(optionLabelSchema).min(1), audience: z.literal("community-members"),
    }),
  ])),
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

export const putProfileChoiceEntrySchema = deleteProfileDateEntrySchema.extend({
  optionIds: z.array(stableIdSchema).min(1, "Choose at least one option.").max(profileChoiceOptionLimit),
  /** The member's confirmation for exactly these choices; there is no default. */
  shared: z.boolean(),
});

export type ProfileDateFormat = z.infer<typeof profileDateFormatSchema>;
export type ProfileDateSettings = z.infer<typeof profileDateSettingsSchema>;
export type UpdateProfileDateSettings = z.infer<typeof updateProfileDateSettingsSchema>;
export type SelfProfileDates = z.infer<typeof selfProfileDatesSchema>;
export type ProfileField = z.infer<typeof profileFieldSchema>;
export type SharedMemberProfile = z.infer<typeof sharedMemberProfileSchema>;
