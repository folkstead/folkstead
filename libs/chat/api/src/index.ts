// Community Chat and Direct Message reports on the API: the feeds, messages, reactions, pins, photos, mentions, search,
// unread totals, live arrivals, the report flows, and their tables. Chat implements two points other features call inside their
// own transactions: core's `AUTOMATIC_POSTS` and Meetups' `MEETUP_CHAT`, both provided by `ChatPostsModule`, and Chat's part of
// the member lifecycle, `chatLifecycle`. The app wires all three.
export { ChatModule } from "./chat.module.js";
export type { ChatPostPush } from "./chat-push.js";
export { ChatAreaSource } from "./chat-area-source.js";
export { ChatAutomaticPosts } from "./automatic-posts.js";
export { chatLifecycle } from "./chat-lifecycle.js";
export { ChatPostsModule } from "./chat-posts.js";
export { MessagePhotosModule } from "./message-photos.js";
export { ChatFeedWakeups, ChatFeedWakeupsModule, recordChatChange } from "./feed-changes.js";
export { recordAttendance, recordMemberJoined } from "./chat-notices.js";
export { ChatPhotoFiles, photoNotFound } from "./chat-photo-files.js";
export {
  findReport, isExpired, missingReport, projectReport, purgeExpiredChatReports, reportPage, resolveReport, staffReports,
} from "./chat-report-records.js";
export type { JoinedReport, ReportDatabase, ReportRecord } from "./chat-report-records.js";
export {
  chatCelebration, chatChange, chatDailyRoundupSettings, chatDailyTipSettings, chatFeedHead, chatMessage, chatMessageMeetup, chatMessageMention, chatMessageReport, chatMessageThread,
  chatMutation, chatPhoto, meetupPhotoReport, chatPollVote, chatReaction, chatReadPosition,
} from "./schema.js";
