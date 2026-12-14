import { z } from "zod";

export const pollQuestionMax = 2_000;
export const pollOptionMax = 120;
export const pollOptionLimit = 6;
const pollOptionsSchema = z.array(z.string().trim().min(1).max(pollOptionMax)).min(2).max(pollOptionLimit)
  .refine((options) => new Set(options.map((option) => option.toLowerCase())).size === options.length, {
    message: "Give each option a different label.",
  });

export const createChatPollSchema = z.strictObject({
  question: z.string().trim().min(1).max(pollQuestionMax),
  options: pollOptionsSchema,
  showResultsWhileOpen: z.boolean(),
});
export type CreateChatPoll = z.infer<typeof createChatPollSchema>;

const optionIndex = z.int().min(0).max(pollOptionLimit - 1);
export const setChatPollSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("vote"), optionIndex, operationKey: z.uuid() }),
  z.strictObject({ action: z.literal("close"), operationKey: z.uuid() }),
]);
export type SetChatPoll = z.infer<typeof setChatPollSchema>;

export const chatPollSchema = z.strictObject({
  options: pollOptionsSchema,
  selectedOptionIndex: optionIndex.nullable(),
  totals: z.array(z.int().nonnegative()).min(2).max(pollOptionLimit).nullable(),
  closed: z.boolean(),
  canClose: z.boolean(),
  revision: z.int().nonnegative(),
});
export type ChatPoll = z.infer<typeof chatPollSchema>;
