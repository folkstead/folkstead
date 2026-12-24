import { z } from "zod";
import { displayNameSchema } from "#contracts/community";
import { isProfileDateValue, profileLinkSchema, profileTextValueSchema } from "#profile-dates/contracts";

// These are preferences for a future review. They never grant access or celebration consent.
const preference = z.enum(["private", "community", "skip"]);
const short = z.strictObject({ value: profileTextValueSchema("short"), preference }).nullable();
const website = z.string().trim().regex(/^https:\/\//i, "Enter a website that starts with https://.").pipe(profileLinkSchema);
const birthday = z.string().refine((value) => isProfileDateValue("month-day", value), "Choose a valid month and day.");

export const accountDetailFieldsSchema = z.strictObject({
  displayName: z.strictObject({ value: displayNameSchema, preference: z.enum(["suggest", "skip"]) }).nullable(),
  aboutMe: z.strictObject({ value: profileTextValueSchema("multiline"), preference }).nullable(),
  interests: short,
  town: short,
  website: z.strictObject({ value: website, preference }).nullable(),
  birthday: z.strictObject({ value: birthday, preference: z.enum(["private", "skip"]) }).nullable(),
});

const revision = z.number().int().nonnegative();
export const accountDetailsSchema = z.strictObject({ revision, details: accountDetailFieldsSchema });
export const saveAccountDetailsSchema = z.strictObject({ expectedRevision: revision, details: accountDetailFieldsSchema });
export type AccountDetails = z.infer<typeof accountDetailsSchema>;
