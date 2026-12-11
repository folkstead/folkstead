import { z } from "zod";

export const memberDirectoryEntrySchema = z.strictObject({
  membershipId: z.uuid(),
  displayName: z.string().min(1),
});

export const memberDirectorySchema = z.strictObject({
  viewerMembershipId: z.uuid(),
  members: z.array(memberDirectoryEntrySchema),
});

export type MemberDirectory = z.infer<typeof memberDirectorySchema>;
