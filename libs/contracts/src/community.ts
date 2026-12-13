import { z } from "zod";

export const displayNameSchema = z.string().trim().min(1, "Enter a name.").max(60);
export const communityThemes = ["grove", "clay", "ink", "tide", "plum", "berry", "ochre", "olive", "slate"] as const;
export const communityThemeSchema = z.enum(communityThemes);
export const communityRoleSchema = z.enum(["owner", "member"]);
export const chatHistoryAccessSchema = z.enum(["all", "after-join"]);
export const directMessagesModeSchema = z.enum(["on", "off"]);
export const chatPhotosModeSchema = z.enum(["on", "off"]);
export const noticeModeSchema = z.enum(["on", "off"]);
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
export const directMessagesSettingSchema = z.strictObject({ directMessages: directMessagesModeSchema });
export const updateDirectMessagesSchema = z.strictObject({ directMessages: directMessagesModeSchema, expectedDirectMessages: directMessagesModeSchema });
export const chatNoticesSettingSchema = z.strictObject({ joinNotices: noticeModeSchema, attendanceNotices: noticeModeSchema });
export const updateChatNoticesSchema = z.strictObject({
  joinNotices: noticeModeSchema, attendanceNotices: noticeModeSchema, expected: chatNoticesSettingSchema,
});

export const chatPhotosSettingSchema = z.strictObject({ chatPhotos: chatPhotosModeSchema });
export const updateChatPhotosSchema = z.strictObject({ chatPhotos: chatPhotosModeSchema, expectedChatPhotos: chatPhotosModeSchema });
export const directMessagePhotosSettingSchema = z.strictObject({ directMessagePhotos: chatPhotosModeSchema });
export const updateDirectMessagePhotosSchema = z.strictObject({
  directMessagePhotos: chatPhotosModeSchema, expectedDirectMessagePhotos: chatPhotosModeSchema,
});
export const discussionPhotosSettingSchema = z.strictObject({ discussionPhotos: chatPhotosModeSchema });
export const updateDiscussionPhotosSchema = z.strictObject({
  discussionPhotos: chatPhotosModeSchema, expectedDiscussionPhotos: chatPhotosModeSchema,
});

export const communitySchema = z.object({
  id: z.uuid(),
  slug: z.string(),
  name: z.string(),
  purpose: z.string(),
  guidelines: z.string(),
  theme: communityThemeSchema,
  timeZone: z.string(),
  hasLogo: z.boolean(),
  logoVersion: communityLogoVersionSchema.optional(),
  // The effective features. A string, not the enum, so an older bundle still reads a payload that names a newer feature.
  features: z.array(z.string()),
  membership: z.object({ displayName: displayNameSchema, role: communityRoleSchema }),
});

export const communitiesSchema = z.array(communitySchema);

export type Community = z.infer<typeof communitySchema>;
export type CreateCommunity = z.infer<typeof createCommunitySchema>;
export type CommunityDetails = z.infer<typeof communityDetailsSchema>;
export type UpdateCommunityDetails = z.infer<typeof updateCommunityDetailsSchema>;
export type ChatHistoryAccess = z.infer<typeof chatHistoryAccessSchema>;
export type ChatHistorySetting = z.infer<typeof chatHistorySettingSchema>;
export type UpdateChatHistory = z.infer<typeof updateChatHistorySchema>;
export type DirectMessagesMode = z.infer<typeof directMessagesModeSchema>;
export type DirectMessagesSetting = z.infer<typeof directMessagesSettingSchema>;
export type ChatPhotosMode = z.infer<typeof chatPhotosModeSchema>;
export type ChatPhotosSetting = z.infer<typeof chatPhotosSettingSchema>;
export type UpdateChatPhotos = z.infer<typeof updateChatPhotosSchema>;
export type DirectMessagePhotosSetting = z.infer<typeof directMessagePhotosSettingSchema>;
export type UpdateDirectMessagePhotos = z.infer<typeof updateDirectMessagePhotosSchema>;
export type DiscussionPhotosSetting = z.infer<typeof discussionPhotosSettingSchema>;
export type UpdateDiscussionPhotos = z.infer<typeof updateDiscussionPhotosSchema>;
export type UpdateDirectMessages = z.infer<typeof updateDirectMessagesSchema>;
export type UpdateCommunityAppearance = z.infer<typeof updateCommunityAppearanceSchema>;
export type NoticeMode = z.infer<typeof noticeModeSchema>;
export type ChatNoticesSetting = z.infer<typeof chatNoticesSettingSchema>;
export type UpdateChatNotices = z.infer<typeof updateChatNoticesSchema>;
export type UpdateCommunityTimeZone = z.infer<typeof updateCommunityTimeZoneSchema>;
