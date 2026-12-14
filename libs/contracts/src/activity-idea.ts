import { z } from "zod";

export const activityIdeaLinkSchema = z.strictObject({ id: z.uuid(), title: z.string() });
export const activityIdeaPrioritySchema = activityIdeaLinkSchema.extend({ interestCount: z.int().positive() });
export const activityIdeaSchema = activityIdeaLinkSchema.extend({
  description: z.string(),
  authorName: z.string(),
  organizerName: z.string().nullable(),
  hasOrganizer: z.boolean(),
  expiresAt: z.iso.datetime(),
  state: z.enum(["open", "closed", "expired", "converted"]),
  version: z.int().positive(),
  interested: z.boolean(),
  interestCount: z.int().nonnegative(),
  canClose: z.boolean(),
  canOrganize: z.boolean(),
  canConvert: z.boolean(),
  meetupId: z.uuid().nullable(),
});
export const activityIdeasSchema = z.array(activityIdeaSchema);

export type ActivityIdea = z.infer<typeof activityIdeaSchema>;
