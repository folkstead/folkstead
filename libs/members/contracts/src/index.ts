import { z } from "zod";
import { memberBadgeSchema } from "#contracts/member-badges";
import { photoVersionSchema } from "#contracts/profile-photo";

export const memberDirectoryEntrySchema = z.strictObject({
  membershipId: z.uuid(),
  displayName: z.string().min(1),
  owner: z.boolean(),
  photoVersion: photoVersionSchema.nullable(),
  badges: z.array(memberBadgeSchema),
});

export const memberDirectorySchema = z.strictObject({
  viewerMembershipId: z.uuid(),
  members: z.array(memberDirectoryEntrySchema),
});

export type MemberDirectory = z.infer<typeof memberDirectorySchema>;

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
