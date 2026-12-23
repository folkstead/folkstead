// What every API feature builds on: the database token, the app configuration and mail tokens, the shared tables, session and membership guards,
// input validation, feature switches, live wakeups for open pages, and the extension points core owns (member extensions, automatic posts and
// the scheduled posts behind them).
export { DATABASE, openDatabase } from "./database.js";
export type { Database } from "./database.js";
export { clearSwitchingPrompt, hasSwitchingPrompt, recordSwitchingPrompt } from "./switching-prompt.js";
export * from "./schema.js";
export { AUTH, communityActivityClaim, platformAccount, readPlatformSession, SessionGuard } from "./session.guard.js";
export type { SessionAuth } from "./session.guard.js";
export { activePlatformAccount, findActivePlatformAccount, hasPasskey, isPlaceholderEmail, placeholderEmail } from "./account-eligibility.js";
export { APP_CONFIG } from "./app-config.js";
export { MAIL } from "./mail.js";
export type { MailService, Message } from "./mail.js";
export { activeCommunityAccount, activeCommunityMember, MembershipGuard, missingCommunity, storedAdminPermissions } from "./membership.guard.js";
export { validation } from "./validation.js";
export { comparableDisplayName } from "./display-names.js";
export { CommunityPhotoFiles, encodePhoto, photoVersion } from "./community-photos.js";
export type { PhotoShape } from "./community-photos.js";
export type { FeatureRow } from "./features.js";
export { areaEnabled, communitiesWithArea, communitiesWithFeature, communityFeatureAccess, communityFeatures, featureChosen, featureEnabled, requireFeature, storedFeatureAvailability, storedFeatureSwitches, storedTabOrder } from "./features.js";
export { MEMBER_ACCESS_STATUS, MEMBER_BADGES, MEMBER_BLOCKS, MEMBER_LIFECYCLE, MemberAccessStatuses, memberExtensions, MemberBadges, MemberLifecycle, MemberVisibility } from "./member-extensions.js";
export type { MemberAccessStatus, MemberAccessStatusAsk, MemberAccessStatusSource, MemberBadgeAsk, MemberBadgeSource, MemberBlocks, MemberLifecycleSource } from "./member-extensions.js";
export { AUTOMATIC_POSTS, quietAutomaticPosts } from "./automatic-posts.js";
export type { AutomaticPost, AutomaticPostCommunity, AutomaticPosts, AutomaticPostWithdrawal } from "./automatic-posts.js";
export { ScheduledPosts, ScheduledPostsModule } from "./scheduled-posts.js";
export type { ScheduledPostSource } from "./scheduled-posts.js";
export { CommunityWakeups, CommunityWakeupsModule } from "./community-wakeups.js";
export { purgeCommunityActivity, recordCommunityActivity, searchCommunityActivity } from "./activity-log.js";
