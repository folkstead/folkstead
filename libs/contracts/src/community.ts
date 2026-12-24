import { z } from "zod";

/** A membership's independent privacy switches save only over the value the member saw. */
export const memberSharingSchema = z.strictObject({ shown: z.boolean() });
export const updateMemberSharingSchema = memberSharingSchema.extend({ expectedShown: z.boolean() });
export type MemberSharing = z.infer<typeof memberSharingSchema>;
export type UpdateMemberSharing = z.infer<typeof updateMemberSharingSchema>;

export const displayNameSchema = z.string().trim().min(1, "Enter a name.").max(60);
export const memberDisplayNameSchema = z.object({ displayName: displayNameSchema });
export const updateDisplayNameSchema = memberDisplayNameSchema.extend({
  expectedDisplayName: displayNameSchema,
});
export type UpdateDisplayName = z.infer<typeof updateDisplayNameSchema>;
export const communityThemes = ["grove", "clay", "ink", "tide", "plum", "berry", "ochre", "amber", "olive", "slate"] as const;
export const communityThemeSchema = z.enum(communityThemes);
export const communityRoles = ["owner", "admin", "member"] as const;
export const communityRoleSchema = z.enum(communityRoles);
export type CommunityRole = z.infer<typeof communityRoleSchema>;

export const adminPermissionsSchema = z.strictObject({
  announcements: z.boolean(),
  settings: z.boolean(),
  profileFields: z.boolean(),
  activityLog: z.boolean(),
  removeMembers: z.boolean(),
  memberReminders: z.boolean(),
  addMembers: z.boolean(),
});
export type AdminPermissions = z.infer<typeof adminPermissionsSchema>;
export type AdminPermission = keyof AdminPermissions;

export const updateAdminPermissionSchema = z.strictObject({
  permission: adminPermissionsSchema.keyof(),
  allowed: z.boolean(),
  expectedAllowed: z.boolean(),
});
export type UpdateAdminPermission = z.infer<typeof updateAdminPermissionSchema>;

export function canAdminister(role: CommunityRole) {
  return role === "owner" || role === "admin";
}

export function hasAdminPermission(
  member: { role: CommunityRole; adminPermissions?: AdminPermissions | undefined },
  permission: AdminPermission,
) {
  return member.role === "owner" || (member.role === "admin" && member.adminPermissions?.[permission] === true);
}
export const chatHistoryAccessSchema = z.enum(["all", "after-join"]);
export const communityLogoVersionSchema = z.string().regex(/^[a-f0-9]{16}$/);
export const expectedCommunityLogoVersionHeader = "x-expected-logo-version";
export const noCommunityLogoVersion = "none";
export const expectedCommunityLogoVersionSchema = z.union([communityLogoVersionSchema, z.literal(noCommunityLogoVersion)]);

/** An IANA zone name the runtime accepts. It is stored as given, not canonicalized. */
export const communityTimeZoneSchema = z.string().trim().max(100, "Choose a valid time zone.")
  .regex(/^[A-Za-z][A-Za-z0-9_+/\-]*$/, "Choose a valid time zone.")
  .refine((timeZone) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone });
      return true;
    } catch (error) {
      if (error instanceof RangeError) return false;
      throw error;
    }
  }, "Choose a valid time zone.");

/**
 * Zones a browser may list under an old name, with the current IANA name. From the `iana` attribute in CLDR's
 * `common/bcp47/timezone.xml`: its 19 ids whose current IANA name differs. Both spellings name the same zone.
 */
export const renamedTimeZones: ReadonlyMap<string, string> = new Map([
  ["America/Buenos_Aires", "America/Argentina/Buenos_Aires"],
  ["America/Catamarca", "America/Argentina/Catamarca"],
  ["America/Cordoba", "America/Argentina/Cordoba"],
  ["America/Jujuy", "America/Argentina/Jujuy"],
  ["America/Mendoza", "America/Argentina/Mendoza"],
  ["America/Coral_Harbour", "America/Atikokan"],
  ["America/Godthab", "America/Nuuk"],
  ["America/Indianapolis", "America/Indiana/Indianapolis"],
  ["America/Louisville", "America/Kentucky/Louisville"],
  ["Africa/Asmera", "Africa/Asmara"],
  ["Asia/Calcutta", "Asia/Kolkata"],
  ["Asia/Katmandu", "Asia/Kathmandu"],
  ["Asia/Rangoon", "Asia/Yangon"],
  ["Asia/Saigon", "Asia/Ho_Chi_Minh"],
  ["Atlantic/Faeroe", "Atlantic/Faroe"],
  ["Europe/Kiev", "Europe/Kyiv"],
  ["Pacific/Enderbury", "Pacific/Kanton"],
  ["Pacific/Ponape", "Pacific/Pohnpei"],
  ["Pacific/Truk", "Pacific/Chuuk"],
]);

/** The current IANA name for a zone given under either spelling. Other names come back unchanged. */
export const currentTimeZoneName = (timeZone: string) => renamedTimeZones.get(timeZone) ?? timeZone;

export const createCommunitySchema = z.object({
  name: z.string().trim().min(1, "Enter a community name.").max(70),
  purpose: z.string().trim().min(1, "Say what brings you together.").max(300),
  displayName: displayNameSchema,
  guidelines: z.string().trim().min(1, "Enter community guidelines.").max(1_000),
  theme: communityThemeSchema,
  timeZone: communityTimeZoneSchema.optional(),
}).strict();

export const communityDetailsSchema = createCommunitySchema.pick({ name: true, purpose: true, guidelines: true });
export const updateCommunityDetailsSchema = communityDetailsSchema.extend({ expected: communityDetailsSchema });
export const updateCommunityAppearanceSchema = z.strictObject({ theme: communityThemeSchema, expectedTheme: communityThemeSchema });
export const updateCommunityTimeZoneSchema = z.strictObject({ timeZone: communityTimeZoneSchema, expectedTimeZone: communityTimeZoneSchema });

export const chatHistorySettingSchema = z.strictObject({ chatHistory: chatHistoryAccessSchema });
export const updateChatHistorySchema = z.strictObject({ chatHistory: chatHistoryAccessSchema, expectedChatHistory: chatHistoryAccessSchema });
export const communityEmailPolicies = ["verified-email-required", "no-email-required"] as const;
export const communityEmailPolicySchema = z.enum(communityEmailPolicies);
export const emailPolicySettingSchema = z.object({ emailPolicy: communityEmailPolicySchema });
export const updateEmailPolicySchema = z.strictObject({ emailPolicy: communityEmailPolicySchema, expectedPolicy: communityEmailPolicySchema });

export const communitySchema = z.object({
  id: z.uuid(),
  slug: z.string(),
  name: z.string(),
  purpose: z.string(),
  guidelines: z.string(),
  theme: communityThemeSchema,
  timeZone: z.string(),
  emailPolicy: communityEmailPolicySchema.optional(),
  hasLogo: z.boolean(),
  logoVersion: communityLogoVersionSchema.optional(),
  // The effective features. A string, not the enum, so an older bundle still reads a payload that names a newer feature.
  features: z.array(z.string()),
  // The owner's order of the movable tabs. Strings, not the enum, so an older bundle still reads a payload that names a newer area; absent or empty means record order.
  tabOrder: z.array(z.string()).optional(),
  membership: z.object({ displayName: displayNameSchema, role: communityRoleSchema, adminPermissions: adminPermissionsSchema.optional() }),
});

export const communitiesSchema = z.array(communitySchema);

export const communityActivityReportSchema = z.strictObject({
  activityClaim: z.string().regex(/^[a-f0-9]{64}$/),
});
export const communityViewSchema = communitySchema.extend({
  activityClaim: communityActivityReportSchema.shape.activityClaim.optional(),
  switchingPromptPending: z.literal(true).optional(),
});

export const switchingPromptClaimSchema = z.strictObject({ show: z.boolean() });

export type Community = z.infer<typeof communitySchema>;
export type CommunityView = z.infer<typeof communityViewSchema>;
export type CreateCommunity = z.infer<typeof createCommunitySchema>;
export type CommunityDetails = z.infer<typeof communityDetailsSchema>;
export type UpdateCommunityDetails = z.infer<typeof updateCommunityDetailsSchema>;
export type ChatHistoryAccess = z.infer<typeof chatHistoryAccessSchema>;
export type ChatHistorySetting = z.infer<typeof chatHistorySettingSchema>;
export type UpdateChatHistory = z.infer<typeof updateChatHistorySchema>;
export type UpdateCommunityAppearance = z.infer<typeof updateCommunityAppearanceSchema>;
export type UpdateCommunityTimeZone = z.infer<typeof updateCommunityTimeZoneSchema>;
