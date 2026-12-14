import { z } from "zod";

export const communityHelpQuestionLimit = 30;
export const communityHelpQuestionLength = 200;
export const communityHelpAnswerLength = 2_000;

// Allow up to six bytes per code unit (JSON escape sequences), plus the list's IDs and JSON fields.
export const communityHelpBodyLimit = communityHelpQuestionLimit * (6 * (communityHelpQuestionLength + communityHelpAnswerLength) + 100) + 100;

export const communityHelpQuestionSchema = z.strictObject({
  id: z.uuidv4().regex(/^[a-f0-9-]+$/),
  question: z.string().trim().min(1, "Enter a question.").max(communityHelpQuestionLength),
  answer: z.string().trim().min(1, "Enter an answer.").max(communityHelpAnswerLength),
});

export const communityHelpQuestionsSchema = z.array(communityHelpQuestionSchema).max(communityHelpQuestionLimit)
  .refine((questions) => new Set(questions.map(({ id }) => id)).size === questions.length, "Each question needs a unique ID.");

export const communityHelpSchema = z.strictObject({ questions: communityHelpQuestionsSchema });
export const communityHelpSettingsSchema = communityHelpSchema.extend({ revision: z.int().nonnegative() });

export type CommunityHelpQuestion = z.infer<typeof communityHelpQuestionSchema>;
export type CommunityHelpSettings = z.infer<typeof communityHelpSettingsSchema>;
