import { communityRoleSchema } from "#contracts/community";
import { z } from "zod";

export { accountDetailFieldsSchema, accountDetailsSchema, saveAccountDetailsSchema } from "./account-details.js";
export type { AccountDetails } from "./account-details.js";

// The list of a community's members is a shared contract: Chat and Profile Dates choose people from it too.
export { memberDirectoryEntrySchema, memberDirectorySchema } from "#contracts/member-directory";
export type { MemberDirectory } from "#contracts/member-directory";

export const memberAccessStatusSchema = z.enum(["active", "suspended"]);
export const memberAccessEntrySchema = z.strictObject({
  membershipId: z.uuid(),
  displayName: z.string().min(1),
  role: communityRoleSchema,
  status: memberAccessStatusSchema,
  accessVersion: z.number().int().nonnegative(),
});

export const memberAccessListSchema = z.strictObject({
  members: z.array(memberAccessEntrySchema.extend({
    lastActiveOn: z.iso.date().nullable(),
    /** This community's setup only. "reprompted" while a request to repeat it is open. */
    setupStatus: z.enum(["complete", "pending", "reprompted"]),
    usualTimesSet: z.boolean(),
    /** Whether this community can notify the member, leaving out quiet hours and pauses. "unknown" while notifications are unavailable. */
    notificationsStatus: z.enum(["reachable", "not-reachable", "unknown"]),
  })),
});

export const updateMemberAccessSchema = z.strictObject({
  status: memberAccessStatusSchema,
  expectedAccessVersion: z.number().int().nonnegative(),
});

export type MemberAccessEntry = z.infer<typeof memberAccessEntrySchema>;
export type MemberAccessList = z.infer<typeof memberAccessListSchema>;
export const updateMemberRoleSchema = z.strictObject({
  role: z.enum(["admin", "member"]),
  expectedAccessVersion: z.number().int().nonnegative(),
});
export type UpdateMemberRole = z.infer<typeof updateMemberRoleSchema>;

export type UpdateMemberAccess = z.infer<typeof updateMemberAccessSchema>;

const removalReasonSchema = z.enum(["abuse", "impersonation", "member-request", "other"]);
export type MemberRemovalReason = z.infer<typeof removalReasonSchema>;
export const memberRemovalReasonLabels: Record<MemberRemovalReason, string> = {
  abuse: "Abuse",
  impersonation: "Impersonation",
  "member-request": "At the member’s request",
  other: "Other",
};
export const removeMembershipSchema = z.strictObject({
  reason: removalReasonSchema,
  expectedAccessVersion: z.number().int().nonnegative(),
});
export type RemoveMembership = z.infer<typeof removeMembershipSchema>;

export const memberBlockStatusSchema = z.strictObject({
  blockedByMe: z.boolean(),
});
export type MemberBlockStatus = z.infer<typeof memberBlockStatusSchema>;
export * from "./account-photo.js";
