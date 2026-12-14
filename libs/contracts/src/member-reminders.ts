import { z } from "zod";

export const memberReminderKinds = ["profile-photo", "usual-times"] as const;
export const memberReminderKindSchema = z.enum(memberReminderKinds);
export type MemberReminderKind = z.infer<typeof memberReminderKindSchema>;

export const requestMemberReminderSchema = z.strictObject({
  kind: memberReminderKindSchema,
  expectedAccessVersion: z.number().int().nonnegative(),
});
export type RequestMemberReminder = z.infer<typeof requestMemberReminderSchema>;

export const memberReminderSchema = z.strictObject({ id: z.uuid(), kind: memberReminderKindSchema });
export type MemberReminder = z.infer<typeof memberReminderSchema>;
