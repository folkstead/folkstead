import { z } from "zod";

/** Something a feature shows beside a member's name. The label comes from the feature's record. */
export const memberBadgeSchema = z.strictObject({ feature: z.string(), label: z.string() });
export type MemberBadge = z.infer<typeof memberBadgeSchema>;
