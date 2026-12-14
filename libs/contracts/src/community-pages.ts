import { z } from "zod";

export const communityPageLimit = 10;
export const communityPageTitleLength = 80;
export const communityPageTextLength = 10_000;

// JSON escapes can occupy six bytes per code unit. Allow room for the IDs and request fields too.
export const communityPagesBodyLimit = communityPageLimit * (6 * (communityPageTitleLength + communityPageTextLength) + 100) + 100;

export const communityPageIdSchema = z.uuidv4().regex(/^[a-f0-9-]+$/);
const communityPageSummarySchema = z.strictObject({
  id: communityPageIdSchema,
  title: z.string().trim().min(1, "Enter a title.").max(communityPageTitleLength),
});
export const communityPageSchema = communityPageSummarySchema.extend({
  body: z.string().trim().min(1, "Enter the page text.").max(communityPageTextLength),
});
const storedPageSchema = communityPageSchema.extend({ updatedAt: z.iso.datetime() });

function orderedPages<Page extends { id: string }>(schema: z.ZodType<Page>) {
  return z.array(schema).max(communityPageLimit)
    .refine((pages) => new Set(pages.map(({ id }) => id)).size === pages.length, "Each page needs a unique ID.");
}

export const communityPageListSchema = z.strictObject({ pages: orderedPages(communityPageSummarySchema) });
export const storedCommunityPagesSchema = orderedPages(storedPageSchema);
const revision = z.int().nonnegative();
export const communityPagesSaveSchema = z.strictObject({ pages: orderedPages(communityPageSchema), revision });
export const communityPagesSettingsSchema = z.strictObject({ pages: storedCommunityPagesSchema, revision });

export type CommunityPage = z.infer<typeof communityPageSchema>;
export type CommunityPageList = z.infer<typeof communityPageListSchema>;
export type CommunityPagesSettings = z.infer<typeof communityPagesSettingsSchema>;
