import { sql } from "drizzle-orm";
import { sqliteTable, integer, text, index, unique, uniqueIndex, foreignKey, primaryKey, check } from "drizzle-orm/sqlite-core";
import { chatEmojis } from "#contracts/chat";
import { pollOptionLimit } from "#contracts/chat-poll";
import type { StoredChatPoll } from "#messaging/api";
import type { DailyRoundupNotice } from "#contracts/daily-roundup";
import { community, membership, user } from "#platform/api/schema";
// The table file itself: drizzle-kit cannot load the library entry, whose Nest decorators it does not compile. Chat may
// import Meetups because Attendance Notices, a part of Chat, requires it (libs/contracts/src/features.ts).
import { meetup } from "#meetups/api/schema";

export type StoredDailyRoundup = Omit<DailyRoundupNotice, "quickInvites"> & {
  quickInvites: (Pick<DailyRoundupNotice["quickInvites"][number], "id" | "title" | "startAt"> & { version: number })[];
};

// The Discussions table a shared topic is a row of, named here only so the database keeps the foreign key below. Chat does
// not import Discussions and never queries this: it reads a topic through `CHAT_SHAREABLES`. It is not exported, so
// drizzle-kit and the app's schema take the table from Discussions alone.
const sharedTopic = sqliteTable("thread", { communityId: text("community_id").notNull(), id: text("id").notNull() });

export const chatFeedHead = sqliteTable("chat_feed_head", {
  communityId: text("community_id").notNull().references(() => community.id, { onDelete: "cascade" }),
  feed: text("feed", { enum: ["community", "announcements"] }).notNull(),
  messageHead: integer("message_head").notNull().default(0),
  changeHead: integer("change_head").notNull().default(0),
}, (table) => [primaryKey({ columns: [table.communityId, table.feed] })]);

export const chatMessage = sqliteTable("chat_message", {
  id: text("id").primaryKey(),
  communityId: text("community_id").notNull(),
  feed: text("feed", { enum: ["community", "announcements"] }).notNull(),
  authorId: text("author_id").notNull(),
  createOperationKey: text("create_operation_key").notNull(),
  createFingerprint: text("create_fingerprint").notNull(),
  sequence: integer("sequence").notNull(),
  version: integer("version").notNull().default(1),
  reactionRevision: integer("reaction_revision").notNull().default(0),
  pinnedAt: integer("pinned_at", { mode: "timestamp_ms" }),
  pinRevision: integer("pin_revision").notNull().default(0),
  body: text("body"),
  poll: text("poll", { mode: "json" }).$type<StoredChatPoll>(),
  pollRevision: integer("poll_revision").notNull().default(0),
  quoteMessageId: text("quote_message_id"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  removedAt: integer("removed_at", { mode: "timestamp_ms" }),
  // Activity notices share the feed sequence but are not messages. The author is the member the notice is about.
  noticeKind: text("notice_kind", { enum: ["member-joined", "meetup-attendance"] }),
  // Single-column reference: SQLite cannot add a composite foreign key to an existing table. The service scopes it by community.
  noticeMeetupId: text("notice_meetup_id").references(() => meetup.id),
  // Whether the member shared attendance; an unshared attendance notice is served without its author.
  noticeShared: integer("notice_shared", { mode: "boolean" }),
  // Keep the reference when the invite is removed, so the feed can still show an unavailable card.
  quickInviteId: text("quick_invite_id"),
  meetupPhotoId: text("meetup_photo_id"),
  // A celebration card is a message-like entry that members can react to and reply to. The notice columns stay null, because
  // SQLite cannot change the notice shape check without rebuilding the table; this column carries its own check instead.
  cardKind: text("card_kind", { enum: ["celebration"] }),
  // The local calendar date for a Daily Tip. Its text is snapshotted in body; every other entry leaves this null.
  dailyTipDay: text("daily_tip_day"),
  dailyRoundupDay: text("daily_roundup_day"),
  dailyRoundupEndsAt: integer("daily_roundup_ends_at", { mode: "timestamp_ms" }),
  dailyRoundup: text("daily_roundup", { mode: "json" }).$type<StoredDailyRoundup>(),
}, (table) => [
  unique("chat_message_community_feed_id").on(table.communityId, table.feed, table.id),
  unique("chat_message_sequence").on(table.communityId, table.feed, table.sequence),
  foreignKey({ columns: [table.communityId, table.authorId], foreignColumns: [membership.communityId, membership.id] }),
  foreignKey({ columns: [table.communityId, table.feed, table.quoteMessageId], foreignColumns: [table.communityId, table.feed, table.id] }),
  uniqueIndex("chat_message_create_operation").on(table.communityId, table.feed, table.authorId, table.createOperationKey),
  index("chat_message_timeline").on(table.communityId, table.feed, table.sequence),
  index("chat_message_quote").on(table.communityId, table.feed, table.quoteMessageId),
  index("chat_message_meetup_photo").on(table.communityId, table.meetupPhotoId).where(sql`${table.meetupPhotoId} is not null`),
  uniqueIndex("chat_message_quick_invite").on(table.communityId, table.quickInviteId)
    .where(sql`${table.quickInviteId} is not null`),
  index("chat_message_pins").on(table.communityId, table.feed, table.pinnedAt, table.id),
  check("chat_message_notice_shape", sql`(${table.noticeKind} is null and ${table.noticeMeetupId} is null and ${table.noticeShared} is null)
    or (${table.noticeKind} = 'member-joined' and ${table.feed} = 'community' and ${table.body} is null and ${table.noticeMeetupId} is null and ${table.noticeShared} is null)
    or (${table.noticeKind} = 'meetup-attendance' and ${table.feed} = 'community' and ${table.body} is null and ${table.noticeMeetupId} is not null and ${table.noticeShared} is not null)`),
  check("chat_message_card_shape", sql`${table.cardKind} is null
    or (${table.cardKind} = 'celebration' and ${table.noticeKind} is null and ${table.feed} = 'community' and ${table.body} is null)`),
  // A membership has one join notice ever, and a member one live attendance notice per Meetup.
  uniqueIndex("chat_message_join_notice").on(table.communityId, table.authorId).where(sql`${table.noticeKind} = 'member-joined'`),
  // Finds a Meetup's notices when its title changes, or when it is rescheduled or cancelled.
  index("chat_message_notice_meetup").on(table.communityId, table.noticeMeetupId).where(sql`${table.noticeKind} = 'meetup-attendance'`),
  uniqueIndex("chat_message_attendance_notice").on(table.communityId, table.authorId, table.noticeMeetupId)
    .where(sql`${table.noticeKind} = 'meetup-attendance' and ${table.removedAt} is null`),
  uniqueIndex("chat_message_daily_tip_day").on(table.communityId, table.dailyTipDay).where(sql`${table.dailyTipDay} is not null`),
  uniqueIndex("chat_message_daily_roundup_day").on(table.communityId, table.dailyRoundupDay).where(sql`${table.dailyRoundupDay} is not null`),
  index("chat_message_live_roundup").on(table.communityId, table.dailyRoundupEndsAt).where(sql`${table.dailyRoundupEndsAt} is not null`),
]);

export const chatDailyTipSettings = sqliteTable("chat_daily_tip_settings", {
  communityId: text("community_id").primaryKey().references(() => community.id, { onDelete: "cascade" }),
  tips: text("tips", { mode: "json" }).$type<string[]>().notNull(),
  revision: integer("revision").notNull(),
});

export const chatDailyRoundupSettings = sqliteTable("chat_daily_roundup_settings", {
  communityId: text("community_id").primaryKey().references(() => community.id, { onDelete: "cascade" }),
  hour: integer("hour").notNull(),
  revision: integer("revision").notNull(),
}, (table) => [check("chat_daily_roundup_hour", sql`${table.hour} between 0 and 23`)]);

export const chatPollVote = sqliteTable("chat_poll_vote", {
  communityId: text("community_id").notNull(),
  feed: text("feed", { enum: ["community", "announcements"] }).notNull(),
  messageId: text("message_id").notNull(),
  memberId: text("member_id").notNull(),
  optionIndex: integer("option_index").notNull(),
  revision: integer("revision").notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.feed, table.messageId, table.memberId] }),
  check("chat_poll_vote_option_index", sql`${table.optionIndex} >= 0 and ${table.optionIndex} < ${sql.raw(String(pollOptionLimit))}`),
  foreignKey({ columns: [table.communityId, table.feed, table.messageId], foreignColumns: [chatMessage.communityId, chatMessage.feed, chatMessage.id] }).onDelete("cascade"),
  foreignKey({ columns: [table.communityId, table.memberId], foreignColumns: [membership.communityId, membership.id] }).onDelete("cascade"),
]);

// What a celebration card celebrates: the member, the field, the date it counted from, and the milestone. Two unique indexes
// keep it to one card per member, field, starting date, and milestone (so a reset date is celebrated again), and one card per
// member, field, and celebration day (so repeated date edits never post a second card in a day).
export const chatCelebration = sqliteTable("chat_celebration", {
  communityId: text("community_id").notNull(),
  feed: text("feed", { enum: ["community"] }).notNull(),
  messageId: text("message_id").notNull(),
  memberId: text("member_id").notNull(),
  fieldId: text("field_id").notNull(),
  startDate: text("start_date").notNull(),
  day: text("day").notNull(),
  unit: text("unit", { enum: ["week", "month", "year"] }).notNull(),
  count: integer("count").notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.feed, table.messageId] }),
  check("chat_celebration_feed", sql`${table.feed} = 'community'`),
  check("chat_celebration_count", sql`${table.count} > 0`),
  foreignKey({ columns: [table.communityId, table.feed, table.messageId], foreignColumns: [chatMessage.communityId, chatMessage.feed, chatMessage.id] }),
  foreignKey({ columns: [table.communityId, table.memberId], foreignColumns: [membership.communityId, membership.id] }),
  uniqueIndex("chat_celebration_milestone").on(table.communityId, table.memberId, table.fieldId, table.startDate, table.unit, table.count),
  uniqueIndex("chat_celebration_day").on(table.communityId, table.memberId, table.fieldId, table.day),
]);

// A photo uploaded for a message in Community Chat, Announcements, a direct message, or Discussions. It is staged
// until a message claims it, and follows that message afterwards.
// The row outlives the file: it keeps the hourly upload count honest and lets a report refer to its evidence.
export const chatPhoto = sqliteTable("chat_photo", {
  id: text("id").primaryKey(),
  communityId: text("community_id").notNull(),
  uploaderId: text("uploader_id").notNull(),
  operationKey: text("operation_key").notNull(),
  fingerprint: text("fingerprint").notNull(),
  storageKey: text("storage_key").notNull().unique(),
  width: integer("width").notNull(),
  height: integer("height").notNull(),
  // Where the photo was uploaded for: a message claims only a photo staged for its own place.
  place: text("place", { enum: ["community", "announcements", "direct", "discussion", "meetup"] }).notNull().default("community"),
  messageId: text("message_id"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  // The file goes once the photo is discarded (its message removed, or never sent) and no report needs it any longer.
  discardedAt: integer("discarded_at", { mode: "timestamp_ms" }),
  retainUntil: integer("retain_until", { mode: "timestamp_ms" }),
  fileRemovedAt: integer("file_removed_at", { mode: "timestamp_ms" }),
}, (table) => [
  foreignKey({ columns: [table.communityId, table.uploaderId], foreignColumns: [membership.communityId, membership.id] }),
  uniqueIndex("chat_photo_operation").on(table.communityId, table.uploaderId, table.operationKey),
  uniqueIndex("chat_photo_message").on(table.communityId, table.messageId).where(sql`${table.messageId} is not null`),
  index("chat_photo_upload_rate").on(table.communityId, table.uploaderId, table.createdAt),
  index("chat_photo_sweep").on(table.fileRemovedAt, table.discardedAt),
]);

export const chatMessageMeetup = sqliteTable("chat_message_meetup", {
  communityId: text("community_id").notNull(),
  feed: text("feed", { enum: ["community"] }).notNull(),
  messageId: text("message_id").notNull(),
  meetupId: text("meetup_id").notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.feed, table.messageId] }),
  check("chat_message_meetup_feed", sql`${table.feed} = 'community'`),
  foreignKey({ columns: [table.communityId, table.feed, table.messageId], foreignColumns: [chatMessage.communityId, chatMessage.feed, chatMessage.id] }),
  foreignKey({ columns: [table.communityId, table.meetupId], foreignColumns: [meetup.communityId, meetup.id] }),
  index("chat_message_meetup_reference").on(table.communityId, table.meetupId),
]);

export const chatMessageThread = sqliteTable("chat_message_thread", {
  communityId: text("community_id").notNull(),
  feed: text("feed", { enum: ["community"] }).notNull(),
  messageId: text("message_id").notNull(),
  threadId: text("thread_id").notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.feed, table.messageId] }),
  check("chat_message_thread_feed", sql`${table.feed} = 'community'`),
  foreignKey({ columns: [table.communityId, table.feed, table.messageId], foreignColumns: [chatMessage.communityId, chatMessage.feed, chatMessage.id] }),
  foreignKey({ columns: [table.communityId, table.threadId], foreignColumns: [sharedTopic.communityId, sharedTopic.id] }),
  index("chat_message_thread_reference").on(table.communityId, table.threadId),
]);

export const chatReaction = sqliteTable("chat_reaction", {
  communityId: text("community_id").notNull(),
  feed: text("feed", { enum: ["community", "announcements"] }).notNull(),
  messageId: text("message_id").notNull(),
  memberId: text("member_id").notNull(),
  emoji: text("emoji", { enum: chatEmojis }).notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.feed, table.messageId, table.emoji, table.memberId] }),
  check("chat_reaction_emoji", sql.raw(`"emoji" in (${chatEmojis.map((emoji) => `'${emoji}'`).join(", ")})`)),
  foreignKey({ columns: [table.communityId, table.feed, table.messageId], foreignColumns: [chatMessage.communityId, chatMessage.feed, chatMessage.id] }),
  foreignKey({ columns: [table.communityId, table.memberId], foreignColumns: [membership.communityId, membership.id] }),
]);

export const chatChange = sqliteTable("chat_change", {
  communityId: text("community_id").notNull(),
  feed: text("feed", { enum: ["community", "announcements"] }).notNull(),
  cursor: integer("cursor").notNull(),
  kind: text("kind", { enum: ["created", "edited", "removed", "quote-updated", "meetup-updated", "reaction-updated", "pin-updated", "poll-updated"] }).notNull(),
  messageId: text("message_id").notNull(),
  messageVersion: integer("message_version").notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.feed, table.cursor] }),
  foreignKey({ columns: [table.communityId, table.feed], foreignColumns: [chatFeedHead.communityId, chatFeedHead.feed] }).onDelete("cascade"),
  foreignKey({ columns: [table.communityId, table.feed, table.messageId], foreignColumns: [chatMessage.communityId, chatMessage.feed, chatMessage.id] }),
  index("chat_change_message").on(table.communityId, table.feed, table.messageId),
]);

export const chatReadPosition = sqliteTable("chat_read_position", {
  communityId: text("community_id").notNull(),
  feed: text("feed", { enum: ["community", "announcements"] }).notNull(),
  memberId: text("member_id").notNull(),
  sequence: integer("sequence").notNull().default(0),
  // Highest message sequence this member cannot see; null means the full history.
  historyFloor: integer("history_floor"),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.feed, table.memberId] }),
  foreignKey({ columns: [table.communityId, table.memberId], foreignColumns: [membership.communityId, membership.id] }).onDelete("cascade"),
]);

export const chatMutation = sqliteTable("chat_mutation", {
  communityId: text("community_id").notNull(),
  feed: text("feed", { enum: ["community", "announcements"] }).notNull(),
  memberId: text("member_id").notNull(),
  messageId: text("message_id").notNull(),
  operationKey: text("operation_key").notNull(),
  kind: text("kind", { enum: ["edit", "remove", "reaction", "pin", "poll"] }).notNull(),
  fingerprint: text("fingerprint").notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.feed, table.memberId, table.operationKey] }),
  foreignKey({ columns: [table.communityId, table.memberId], foreignColumns: [membership.communityId, membership.id] }),
  foreignKey({ columns: [table.communityId, table.feed, table.messageId], foreignColumns: [chatMessage.communityId, chatMessage.feed, chatMessage.id] }),
]);

// Evidence for a member report, stored apart from the live message so removal does not erase it.
// The evidence text, attachment note, reason, and resolution note are purged once expiresAt passes.
export const chatMessageReport = sqliteTable("chat_message_report", {
  id: text("id").primaryKey(),
  communityId: text("community_id").notNull(),
  feed: text("feed", { enum: ["community", "announcements"] }).notNull(),
  messageId: text("message_id").notNull(),
  messageVersion: integer("message_version").notNull(),
  reporterId: text("reporter_id").notNull(),
  reportedId: text("reported_id").notNull(),
  // Who may review it, decided at submission from the roles then and shown to the reporter beforehand. It never changes.
  audience: text("audience", { enum: ["owners", "moderators", "staff"] }).notNull(),
  operationKey: text("operation_key").notNull(),
  fingerprint: text("fingerprint").notNull(),
  evidenceText: text("evidence_text"),
  attachmentKind: text("attachment_kind", { enum: ["meetup", "discussion"] }),
  attachmentTitle: text("attachment_title"),
  // The reported photo, kept (with its file) only until the evidence expires.
  evidencePhotoId: text("evidence_photo_id").references(() => chatPhoto.id),
  reason: text("reason"),
  submittedAt: integer("submitted_at", { mode: "timestamp_ms" }).notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  status: text("status", { enum: ["open", "resolved"] }).notNull().default("open"),
  version: integer("version").notNull().default(1),
  outcome: text("outcome", { enum: ["no-action", "message-removed", "member-action", "community-suspended", "account-suspended"] }),
  note: text("note"),
  resolvedAt: integer("resolved_at", { mode: "timestamp_ms" }),
  resolverId: text("resolver_id"),
  resolvedByStaffId: text("resolved_by_staff_id").references(() => user.id),
  resolveOperationKey: text("resolve_operation_key"),
  resolveFingerprint: text("resolve_fingerprint"),
}, (table) => [
  foreignKey({ columns: [table.communityId, table.feed, table.messageId], foreignColumns: [chatMessage.communityId, chatMessage.feed, chatMessage.id] }),
  foreignKey({ columns: [table.communityId, table.reporterId], foreignColumns: [membership.communityId, membership.id] }),
  foreignKey({ columns: [table.communityId, table.reportedId], foreignColumns: [membership.communityId, membership.id] }),
  foreignKey({ columns: [table.communityId, table.resolverId], foreignColumns: [membership.communityId, membership.id] }),
  uniqueIndex("chat_message_report_operation").on(table.communityId, table.reporterId, table.operationKey),
  uniqueIndex("chat_message_report_open").on(table.communityId, table.feed, table.messageId, table.reporterId).where(sql`${table.status} = 'open'`),
  index("chat_message_report_review").on(table.communityId, table.submittedAt, table.id),
  index("chat_message_report_reporter").on(table.communityId, table.reporterId, table.submittedAt),
  index("chat_message_report_expiry").on(table.expiresAt),
]);

// A report about a gallery upload rather than a message. It shares the moderation queue and retains the same protected image.
export const meetupPhotoReport = sqliteTable("meetup_photo_report", {
  id: text("id").primaryKey(),
  communityId: text("community_id").notNull(),
  photoId: text("photo_id").notNull(),
  reporterId: text("reporter_id").notNull(),
  reportedId: text("reported_id").notNull(),
  audience: text("audience", { enum: ["owners", "moderators", "staff"] }).notNull(),
  operationKey: text("operation_key").notNull(),
  fingerprint: text("fingerprint").notNull(),
  meetupTitle: text("meetup_title"),
  evidencePhotoId: text("evidence_photo_id").references(() => chatPhoto.id),
  reason: text("reason"),
  submittedAt: integer("submitted_at", { mode: "timestamp_ms" }).notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  status: text("status", { enum: ["open", "resolved"] }).notNull().default("open"),
  version: integer("version").notNull().default(1),
  outcome: text("outcome", { enum: ["no-action", "message-removed", "member-action", "community-suspended", "account-suspended"] }),
  note: text("note"),
  resolvedAt: integer("resolved_at", { mode: "timestamp_ms" }),
  resolverId: text("resolver_id"),
  resolvedByStaffId: text("resolved_by_staff_id").references(() => user.id),
  resolveOperationKey: text("resolve_operation_key"),
  resolveFingerprint: text("resolve_fingerprint"),
}, (table) => [
  foreignKey({ columns: [table.communityId, table.reporterId], foreignColumns: [membership.communityId, membership.id] }),
  foreignKey({ columns: [table.communityId, table.reportedId], foreignColumns: [membership.communityId, membership.id] }),
  foreignKey({ columns: [table.communityId, table.resolverId], foreignColumns: [membership.communityId, membership.id] }),
  uniqueIndex("meetup_photo_report_operation").on(table.communityId, table.reporterId, table.operationKey),
  uniqueIndex("meetup_photo_report_open").on(table.communityId, table.photoId, table.reporterId).where(sql`${table.status} = 'open'`),
  index("meetup_photo_report_review").on(table.communityId, table.submittedAt, table.id),
  index("meetup_photo_report_reporter").on(table.communityId, table.reporterId, table.submittedAt),
  index("meetup_photo_report_expiry").on(table.expiresAt),
]);

// Saved mention spans, one row per span, written with the text they belong to. `member_id` null on a chat message
// means everyone. A span is a position in the stored body, so a rename never moves or breaks it.
export const chatMessageMention = sqliteTable("chat_message_mention", {
  communityId: text("community_id").notNull(),
  feed: text("feed", { enum: ["community", "announcements"] }).notNull(),
  messageId: text("message_id").notNull(),
  start: integer("start_offset").notNull(),
  end: integer("end_offset").notNull(),
  memberId: text("member_id"),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.feed, table.messageId, table.start] }),
  check("chat_message_mention_span", sql`${table.start} >= 0 and ${table.end} > ${table.start}`),
  foreignKey({ columns: [table.communityId, table.feed, table.messageId], foreignColumns: [chatMessage.communityId, chatMessage.feed, chatMessage.id] }),
  foreignKey({ columns: [table.communityId, table.memberId], foreignColumns: [membership.communityId, membership.id] }),
  index("chat_message_mention_member").on(table.communityId, table.memberId),
]);
