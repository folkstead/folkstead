import { z } from "zod";

// The list of a community's members is a shared contract: Chat and Profile Dates choose people from it too.
export { memberDirectoryEntrySchema, memberDirectorySchema } from "#contracts/member-directory";
export type { MemberDirectory } from "#contracts/member-directory";

export const memberAccessStatusSchema = z.enum(["active", "suspended"]);
export const memberAccessEntrySchema = z.strictObject({
  membershipId: z.uuid(),
  displayName: z.string().min(1),
  role: z.enum(["owner", "member"]),
  status: memberAccessStatusSchema,
  accessVersion: z.number().int().nonnegative(),
});

export const memberAccessListSchema = z.strictObject({
  members: z.array(memberAccessEntrySchema),
});

export const updateMemberAccessSchema = z.strictObject({
  status: memberAccessStatusSchema,
  expectedAccessVersion: z.number().int().nonnegative(),
});

export type MemberAccessEntry = z.infer<typeof memberAccessEntrySchema>;
export type MemberAccessList = z.infer<typeof memberAccessListSchema>;
export type UpdateMemberAccess = z.infer<typeof updateMemberAccessSchema>;
