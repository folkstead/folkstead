import { z } from "zod";

export const displayNameSchema = z.string().trim().min(1).max(60);
export const communityThemeSchema = z.enum(["grove", "clay", "ink"]);
export const communityRoleSchema = z.enum(["owner", "member"]);

export const createCommunitySchema = z.object({
  name: z.string().trim().min(1).max(70),
  purpose: z.string().trim().min(1).max(300),
  displayName: displayNameSchema,
  guidelines: z.string().trim().min(1).max(1_000),
  theme: communityThemeSchema,
}).strict();

export const communitySchema = z.object({
  id: z.uuid(),
  slug: z.string(),
  name: z.string(),
  purpose: z.string(),
  guidelines: z.string(),
  theme: communityThemeSchema,
  hasLogo: z.boolean(),
  membership: z.object({ displayName: displayNameSchema, role: communityRoleSchema }),
});

export const communitiesSchema = z.array(communitySchema);

export type Community = z.infer<typeof communitySchema>;
export type CreateCommunity = z.infer<typeof createCommunitySchema>;
