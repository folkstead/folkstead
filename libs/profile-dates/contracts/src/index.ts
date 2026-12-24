import { parsePhoneNumberFromString } from "libphonenumber-js/min";
import type { CountryCode } from "libphonenumber-js/min";
import { z } from "zod";
import { displayNameSchema } from "#contracts/community";
import { memberBadgeSchema } from "#contracts/member-badges";
import { photoVersionSchema } from "#contracts/profile-photo";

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

export const profileChoiceSelectionSchema = z.enum(["single", "multiple"]);
export type ProfileChoiceSelection = z.infer<typeof profileChoiceSelectionSchema>;
export const profileTextFormatSchema = z.enum(["short", "multiline"]);
export type ProfileTextFormat = z.infer<typeof profileTextFormatSchema>;
/** Characters allowed after normalization, counted as UTF-16 units like the browser's `maxLength`. */
export const profileTextLimits = { short: 100, multiline: 1000 } as const;
export const profileLinkLimit = 2000;

/**
 * Trims, turns line endings into `\n`, and, for a short value, turns every run of line breaks and the space around
 * it into one space. It splits on lines instead of using a whitespace regex, so long runs of spaces stay linear.
 */
export function normalizeProfileText(format: ProfileTextFormat, raw: string) {
  const text = raw.replace(/\r\n?/g, "\n").trim();
  if (format !== "short") return text;
  return text.split("\n").map((line) => line.trim()).filter((line) => line !== "").join(" ");
}

/** Validates a text value for its field's format; the parsed value is the normalized text to store. */
export function profileTextValueSchema(format: ProfileTextFormat) {
  const limit = profileTextLimits[format];
  return z.string().transform((raw) => normalizeProfileText(format, raw))
    .pipe(z.string().min(1, "Enter some text.").refine((text) => text.length <= limit, "Use " + limit + " characters or fewer."));
}

type LinkResult = { href: string } | { message: string };
/** A scheme is a name and a colon, but `example.com:8080` is a host and a port. */
const schemePattern = /^[a-z][a-z0-9+.-]*:(?!\d)/i;
const invalidLink = { message: "Enter a valid link." };

function checkProfileLink(raw: string): LinkResult {
  const text = raw.trim();
  if (text === "") return { message: "Enter a link." };
  let candidate = "https://" + text;
  if (/^https:\/\//i.test(text)) candidate = text;
  else if (text.startsWith("//")) candidate = "https:" + text;
  else if (schemePattern.test(text)) return { message: "Use a link that starts with https://." };
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return invalidLink;
  }
  const { hostname } = url;
  if (url.protocol !== "https:" || !hostname.includes(".") || hostname.startsWith(".") || hostname.endsWith(".")) return invalidLink;
  // The URL parser turns "1.2" and "0x7f.1" into IPv4 addresses; a real domain ends in a name, not a number.
  if (/^\d+$/.test(hostname.slice(hostname.lastIndexOf(".") + 1))) return invalidLink;
  if (url.username !== "" || url.password !== "") return { message: "Enter a valid link without a username or password." };
  if (url.href.length > profileLinkLimit) return { message: "Use " + profileLinkLimit + " characters or fewer." };
  return { href: url.href };
}

/** The `https` URL to store for what a member typed, or undefined when it is not an acceptable link. */
export function normalizeProfileLink(raw: string): string | undefined {
  const result = checkProfileLink(raw);
  return "href" in result ? result.href : undefined;
}

/** Validates a link; the parsed value is the normalized `https` URL, so a stored link parses to itself. */
export const profileLinkSchema = z.string().transform((raw, ctx) => {
  const result = checkProfileLink(raw);
  if ("href" in result) return result.href;
  ctx.issues.push({ code: "custom", message: result.message, input: raw });
  return z.NEVER;
});

/** The link text shown for a link: its host without a leading `www.`. */
export function profileLinkDomain(href: string) {
  try {
    return new URL(href).hostname.replace(/^www\./, "");
  } catch {
    return href;
  }
}

const fieldBase = {
  id: stableIdSchema,
  name: nameSchema,
  helpText: z.string().trim().max(300).default(""),
  archived: z.boolean(),
  /** Members missing a required value are nudged, never blocked. */
  required: z.boolean().default(false),
};
const dateFieldSchema = z.strictObject({
  ...fieldBase, type: z.literal("date"), format: profileDateFormatSchema, sharing: profileDateSharingSchema,
});
const choiceFieldSchema = z.strictObject({
  ...fieldBase, type: z.literal("choice"), sharing: communityVisibleSchema, selection: profileChoiceSelectionSchema.default("multiple"),
  options: choiceOptionsSchema,
});
const textFieldSchema = z.strictObject({
  ...fieldBase, type: z.literal("text"), sharing: communityVisibleSchema, format: profileTextFormatSchema,
});
const linkFieldSchema = z.strictObject({ ...fieldBase, type: z.literal("link"), sharing: communityVisibleSchema });
const phoneFieldSchema = z.strictObject({ ...fieldBase, type: z.literal("phone"), sharing: profileDateSharingSchema });
const emailFieldSchema = z.strictObject({ ...fieldBase, type: z.literal("email"), sharing: profileDateSharingSchema });
const profileFieldSchema = z.discriminatedUnion("type", [
  dateFieldSchema, choiceFieldSchema, textFieldSchema, linkFieldSchema, phoneFieldSchema, emailFieldSchema,
]);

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

/** Returns the E.164 form of a valid phone number, or null. Numbers without a leading `+` need a default country. */
export function normalizeProfilePhone(input: string, defaultCountry?: CountryCode): string | null {
  const parsed = parsePhoneNumberFromString(input.trim(), defaultCountry);
  return parsed?.isValid() ? parsed.number : null;
}
/** Display form of a stored E.164 number: national for its own country, international when it has none; unparseable text is returned as stored. */
export function formatProfilePhone(e164: string) {
  const parsed = parsePhoneNumberFromString(e164);
  if (!parsed) return e164;
  return parsed.country ? parsed.formatNational() : parsed.formatInternational();
}
export const profilePhoneMessage = "Enter a valid phone number.";
export const profileEmailMessage = "Enter a valid email address.";
const emailAddressSchema = z.string().trim().max(254).pipe(z.email());
/** Returns the trimmed email with a lowercase domain, or null. */
export function normalizeProfileEmail(input: string) {
  const parsed = emailAddressSchema.safeParse(input);
  if (!parsed.success) return null;
  const at = parsed.data.lastIndexOf("@");
  return parsed.data.slice(0, at + 1) + parsed.data.slice(at + 1).toLowerCase();
}
const phoneValueSchema = z.string().transform((value, ctx) => {
  const phone = normalizeProfilePhone(value);
  if (phone === null) ctx.addIssue({ code: "custom", message: profilePhoneMessage });
  return phone ?? "";
});
const emailValueSchema = z.string().transform((value, ctx) => {
  const email = normalizeProfileEmail(value);
  if (email === null) ctx.addIssue({ code: "custom", message: profileEmailMessage });
  return email ?? "";
});
const storedPhoneSchema = z.string().regex(/^\+[1-9]\d{6,14}$/);
const storedEmailSchema = z.string().max(254);

const recipientSchema = z.strictObject({ membershipId: stableIdSchema, displayName: displayNameSchema });

const memberDateFieldSchema = dateFieldSchema.omit({ archived: true, sharing: true, required: true });
const savedEntrySchema = memberDateFieldSchema.extend({ value: dateValueSchema, version: revisionSchema });
const selfDateFieldSchema = savedEntrySchema.extend({
  required: z.boolean(), value: dateValueSchema.nullable(), shared: z.boolean(), sharing: profileDateSharingSchema,
  recipients: z.array(recipientSchema),
});
const memberPhoneFieldSchema = phoneFieldSchema.omit({ archived: true, sharing: true, required: true });
const memberEmailFieldSchema = emailFieldSchema.omit({ archived: true, sharing: true, required: true });
const savedPhoneSchema = memberPhoneFieldSchema.extend({ value: storedPhoneSchema, version: revisionSchema });
const savedEmailSchema = memberEmailFieldSchema.extend({ value: storedEmailSchema, version: revisionSchema });
const selfContactExtras = { required: z.boolean(), shared: z.boolean(), sharing: profileDateSharingSchema, recipients: z.array(recipientSchema) };
const selfPhoneFieldSchema = savedPhoneSchema.extend({ value: storedPhoneSchema.nullable(), ...selfContactExtras });
const selfEmailFieldSchema = savedEmailSchema.extend({ value: storedEmailSchema.nullable(), ...selfContactExtras });
const selfChoiceFieldSchema = choiceFieldSchema.omit({ archived: true }).extend({
  selectedOptionIds: z.array(stableIdSchema), shared: z.boolean(), version: revisionSchema,
});
const savedTextValueSchema = z.string().min(1).max(profileTextLimits.multiline);
const selfTextFieldSchema = textFieldSchema.omit({ archived: true }).extend({
  value: savedTextValueSchema.nullable(), shared: z.boolean(), version: revisionSchema,
});
const selfLinkFieldSchema = linkFieldSchema.omit({ archived: true }).extend({
  value: profileLinkSchema.nullable(), shared: z.boolean(), version: revisionSchema,
});
const inactiveBase = { id: stableIdSchema, name: nameSchema, helpText: fieldBase.helpText, version: revisionSchema };
const inactiveChoiceSchema = z.strictObject({
  ...inactiveBase, type: z.literal("choice"), choices: z.array(optionLabelSchema).min(1),
});
const inactiveTextSchema = z.strictObject({
  ...inactiveBase, type: z.literal("text"), format: profileTextFormatSchema, value: savedTextValueSchema,
});
const inactiveLinkSchema = z.strictObject({ ...inactiveBase, type: z.literal("link"), value: profileLinkSchema });

const celebrationFieldChoiceSchema = z.strictObject({ id: stableIdSchema, name: nameSchema });
/** Owner-only: the chosen field and the active full-date Date fields that could be chosen, in layout order. Whether celebrations post is the `celebrations` feature. */
export const celebrationSettingsSchema = z.strictObject({
  fieldId: stableIdSchema.nullable(),
  fields: z.array(celebrationFieldChoiceSchema),
});
const celebrationValuesSchema = z.strictObject({ fieldId: stableIdSchema.nullable() });
export const updateCelebrationSettingsSchema = celebrationValuesSchema.extend({ expected: celebrationValuesSchema });
/** The member's own consent to be celebrated for one field. It is never read by anyone else. */
export const celebrationConsentSchema = z.strictObject({ consent: z.boolean() });
export const putCelebrationConsentSchema = celebrationConsentSchema;

export const selfProfileDatesSchema = z.strictObject({
  revision: revisionSchema,
  membershipId: stableIdSchema,
  displayName: displayNameSchema,
  photoVersion: photoVersionSchema.nullable(),
  fields: z.array(z.discriminatedUnion("type", [
    selfDateFieldSchema, selfChoiceFieldSchema, selfTextFieldSchema, selfLinkFieldSchema, selfPhoneFieldSchema, selfEmailFieldSchema,
  ])),
  layout: layoutSchema,
  inactiveEntries: z.array(z.discriminatedUnion("type", [
    savedEntrySchema, inactiveChoiceSchema, inactiveTextSchema, inactiveLinkSchema, savedPhoneSchema, savedEmailSchema,
  ])),
  /** The celebrated field and this member's own consent; null when no field is chosen or Celebrations is off. */
  celebration: z.strictObject({ fieldId: stableIdSchema, consent: z.boolean() }).nullable(),
});

const sharedAudienceSchema = z.enum(["selected-members", "community-members"]);

export const sharedMemberProfileSchema = z.strictObject({
  displayName: displayNameSchema,
  photoVersion: photoVersionSchema.nullable(),
  isViewer: z.boolean(),
  blockedByMe: z.boolean().optional(),
  memberSince: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
  owner: z.boolean(),
  admin: z.literal(true).optional(),
  badges: z.array(memberBadgeSchema),
  fields: z.array(z.discriminatedUnion("type", [
    memberDateFieldSchema.omit({ helpText: true }).extend({
      value: dateValueSchema, audience: z.enum(["selected-members", "community-members"]),
    }),
    z.strictObject({
      id: stableIdSchema, name: nameSchema, type: z.literal("choice"),
      choices: z.array(optionLabelSchema).min(1), audience: z.literal("community-members"),
    }),
    z.strictObject({
      id: stableIdSchema, name: nameSchema, type: z.literal("text"), format: profileTextFormatSchema,
      value: savedTextValueSchema, audience: z.literal("community-members"),
    }),
    z.strictObject({
      id: stableIdSchema, name: nameSchema, type: z.literal("link"),
      value: profileLinkSchema, audience: z.literal("community-members"),
    }),
    memberPhoneFieldSchema.omit({ helpText: true }).extend({ value: storedPhoneSchema, audience: sharedAudienceSchema }),
    memberEmailFieldSchema.omit({ helpText: true }).extend({ value: storedEmailSchema, audience: sharedAudienceSchema }),
  ])),
  layout: layoutSchema,
});

export const deleteProfileDateEntrySchema = z.strictObject({
  expectedRevision: revisionSchema,
  expectedVersion: revisionSchema,
});

const shareableEntry = <T extends z.ZodType>(value: T) => deleteProfileDateEntrySchema.extend({
  value,
  shared: z.boolean().default(false),
  recipientIds: z.array(stableIdSchema).max(profileDateRecipientLimit).default([]),
}).refine((input) => !(input.shared && input.recipientIds.length > 0), {
  path: ["recipientIds"], message: "Choose Community Members or selected members, not both.",
});
export const putProfileDateEntrySchema = shareableEntry(dateValueSchema);
/** The value is the member's input or E.164; parsing yields the E.164 the server stores. */
export const putProfilePhoneEntrySchema = shareableEntry(phoneValueSchema);
export const putProfileEmailEntrySchema = shareableEntry(emailValueSchema);

export const putProfileChoiceEntrySchema = deleteProfileDateEntrySchema.extend({
  optionIds: z.array(stableIdSchema).min(1, "Choose at least one option.").max(profileChoiceOptionLimit),
  /** The member's confirmation for exactly these choices; there is no default. */
  shared: z.boolean(),
});

/**
 * What the member typed. The server normalizes and validates it against the saved field's format (text) or as a
 * link, then stores the normalized value.
 */
export const putProfileTextEntrySchema = deleteProfileDateEntrySchema.extend({
  /** Capped well above the field limits (which apply after trimming) so a huge body is rejected before normalizing. */
  value: z.string().max(profileTextLimits.multiline * 4),
  /** The member's confirmation for exactly this value; there is no default. */
  shared: z.boolean(),
});
export const putProfileLinkEntrySchema = putProfileTextEntrySchema.extend({ value: z.string().max(profileLinkLimit * 2) });

/** The signed-in member's required fields they have not completed, in layout order. */
export const requiredProfileSchema = z.strictObject({
  missing: z.array(z.strictObject({ id: stableIdSchema, name: nameSchema })),
  /** True when every missing field was already missing when the member dismissed the Home card. */
  dismissed: z.boolean(),
});
export const dismissRequiredProfileSchema = z.strictObject({ fieldIds: z.array(stableIdSchema).max(500) });
/** Owner-only: how many active members have not completed each active required field. No names or values. */
export const requiredProfileCountsSchema = z.strictObject({
  fields: z.array(z.strictObject({ fieldId: stableIdSchema, missing: z.number().int().nonnegative() })),
});

export type ProfileDateFormat = z.infer<typeof profileDateFormatSchema>;
export type ProfileDateSettings = z.infer<typeof profileDateSettingsSchema>;
export type UpdateProfileDateSettings = z.infer<typeof updateProfileDateSettingsSchema>;
export type CelebrationSettings = z.infer<typeof celebrationSettingsSchema>;
export type UpdateCelebrationSettings = z.infer<typeof updateCelebrationSettingsSchema>;
export type CelebrationConsent = z.infer<typeof celebrationConsentSchema>;
export type SelfProfileDates = z.infer<typeof selfProfileDatesSchema>;
export type ProfileField = z.infer<typeof profileFieldSchema>;
export type SharedMemberProfile = z.infer<typeof sharedMemberProfileSchema>;

export const ownProfileViewSchema = z.strictObject({
  membershipId: stableIdSchema,
  profile: sharedMemberProfileSchema.extend({ isViewer: z.literal(true) }),
});
export type RequiredProfile = z.infer<typeof requiredProfileSchema>;
export type RequiredProfileCounts = z.infer<typeof requiredProfileCountsSchema>;

/** The default profile fields a new community is seeded with that a copy from Your Details may fill. */
export const profileDefaultKeys = ["about-me", "interests", "town", "website", "birthday"] as const;
export const profileDefaultKeySchema = z.enum(profileDefaultKeys);
export type ProfileDefaultKey = z.infer<typeof profileDefaultKeySchema>;

/**
 * The caller's own view of where a copy may go: active, unedited default fields they have not filled here.
 * `filled` lists every field they already hold a value in, so that a saved copy is never taken for a retired field.
 */
export const profileDefaultsSchema = z.strictObject({
  revision: revisionSchema,
  photoVersion: photoVersionSchema.nullable(),
  fields: z.array(z.strictObject({ id: stableIdSchema, key: profileDefaultKeySchema, name: nameSchema, helpText: z.string() })),
  filled: z.array(stableIdSchema),
});
export type ProfileDefaults = z.infer<typeof profileDefaultsSchema>;

/** The rows the member confirmed. `shared` shows a value to community members; a Birthday is never shared by a copy. */
export const copyProfileDefaultsSchema = z.strictObject({
  expectedRevision: revisionSchema,
  entries: z.array(z.strictObject({ fieldId: stableIdSchema, value: z.string().max(2_048), shared: z.boolean() }))
    .min(1).max(profileDefaultKeys.length),
});
export type CopyProfileDefaults = z.infer<typeof copyProfileDefaultsSchema>;
