import { z } from "zod";

export const memberReminderKinds = ["profile-photo", "usual-times", "setup"] as const;
export const memberReminderKindSchema = z.enum(memberReminderKinds);
export type MemberReminderKind = z.infer<typeof memberReminderKindSchema>;

export const requestMemberReminderSchema = z.strictObject({
  kind: memberReminderKindSchema,
  expectedAccessVersion: z.number().int().nonnegative(),
});
export type RequestMemberReminder = z.infer<typeof requestMemberReminderSchema>;

/** What Home lists. A request to repeat setup is not listed there: it reopens the setup card instead. */
export const memberReminderSchema = z.strictObject({ id: z.uuid(), kind: memberReminderKindSchema.exclude(["setup"]) });
export type MemberReminder = z.infer<typeof memberReminderSchema>;
