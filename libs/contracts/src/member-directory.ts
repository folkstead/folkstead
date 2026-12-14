import { z } from "zod";
import { memberBadgeSchema } from "./member-badges.js";
import { photoVersionSchema } from "./profile-photo.js";

// The active members of a community, as any member may list them to choose someone: Members shows the list, Chat starts a
// direct message from it, and Profile Dates picks who a date is shared with.
export const memberDirectoryEntrySchema = z.strictObject({
  membershipId: z.uuid(),
  displayName: z.string().min(1),
  owner: z.boolean(),
  admin: z.literal(true).optional(),
  photoVersion: photoVersionSchema.nullable(),
  badges: z.array(memberBadgeSchema),
});

export const memberDirectorySchema = z.strictObject({
  viewerMembershipId: z.uuid(),
  members: z.array(memberDirectoryEntrySchema),
});

export type MemberDirectory = z.infer<typeof memberDirectorySchema>;
