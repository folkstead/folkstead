import { sql } from "drizzle-orm";
import { sqliteTable, integer, text, index, unique, uniqueIndex, foreignKey, primaryKey, check } from "drizzle-orm/sqlite-core";
import { chatEmojis } from "../../../../libs/contracts/src/chat.js";
import { communityThemes } from "../../../../libs/contracts/src/community.js";
import { profileSectionIcons } from "../../../../libs/contracts/src/profile-dates.js";

export const user = sqliteTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: integer("email_verified", { mode: "boolean" }).notNull().default(false),
  image: text("image"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  status: text("status", { enum: ["active", "suspended"] }).notNull().default("active"),
});

export const session = sqliteTable("session", {
  id: text("id").primaryKey(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  token: text("token").notNull().unique(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
}, (table) => [index("session_user").on(table.userId)]);

export const account = sqliteTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: integer("access_token_expires_at", { mode: "timestamp_ms" }),
  refreshTokenExpiresAt: integer("refresh_token_expires_at", { mode: "timestamp_ms" }),
  scope: text("scope"),
  password: text("password"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => [index("account_user").on(table.userId)]);

export const verification = sqliteTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => [index("verification_identifier").on(table.identifier)]);

export const community = sqliteTable("community", {
  id: text("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  purpose: text("purpose").notNull(),
  guidelines: text("guidelines").notNull(),
  theme: text("theme", { enum: communityThemes }).notNull(),
  chatHistory: text("chat_history", { enum: ["all", "after-join"] }).notNull().default("all"),
  directMessages: text("direct_messages", { enum: ["on", "off"] }).notNull().default("on"),
  chatPhotos: text("chat_photos", { enum: ["on", "off"] }).notNull().default("on"),
  timeZone: text("time_zone").notNull().default("UTC"),
  joinNotices: text("join_notices", { enum: ["on", "off"] }).notNull().default("on"),
  attendanceNotices: text("attendance_notices", { enum: ["on", "off"] }).notNull().default("on"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

export const membership = sqliteTable("membership", {
  id: text("id").primaryKey(),
  communityId: text("community_id").notNull().references(() => community.id),
  accountId: text("account_id").notNull().references(() => user.id),
  displayName: text("display_name").notNull(),
  role: text("role", { enum: ["owner", "member"] }).notNull(),
  createOperationKey: text("create_operation_key"),
  createRequestFingerprint: text("create_request_fingerprint"),
  status: text("status", { enum: ["active", "suspended", "revoked"] }).notNull().default("active"),
  accessVersion: integer("access_version").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => [
  unique("membership_account").on(table.communityId, table.accountId),
  unique("membership_community_id").on(table.communityId, table.id),
  index("membership_account_status").on(table.accountId, table.status),
  uniqueIndex("membership_create_operation").on(table.accountId, table.createOperationKey),
]);
export const invitation = sqliteTable("invitation", {
  id: text("id").primaryKey(),
  communityId: text("community_id").notNull().references(() => community.id),
  email: text("email").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  acceptedAt: integer("accepted_at", { mode: "timestamp_ms" }),
  revokedAt: integer("revoked_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  deliveryStatus: text("delivery_status", { enum: ["pending", "sent", "failed", "not_requested"] }).notNull().default("pending"),
}, (table) => [index("invitation_community_email").on(table.communityId, table.email)]);

export const thread = sqliteTable("thread", {
  id: text("id").primaryKey(),
  communityId: text("community_id").notNull().references(() => community.id),
  authorId: text("author_id").notNull(),
  createOperationKey: text("create_operation_key"),
  title: text("title").notNull(),
  body: text("body").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => [
  unique("thread_community_id").on(table.communityId, table.id),
  foreignKey({ columns: [table.communityId, table.authorId], foreignColumns: [membership.communityId, membership.id] }),
  index("thread_page").on(table.communityId, table.createdAt, table.id),
  uniqueIndex("thread_create_operation").on(table.communityId, table.authorId, table.createOperationKey),
]);

export const reply = sqliteTable("reply", {
  id: text("id").primaryKey(),
  communityId: text("community_id").notNull(),
  threadId: text("thread_id").notNull(),
  authorId: text("author_id").notNull(),
  createOperationKey: text("create_operation_key"),
  body: text("body").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => [
  foreignKey({ columns: [table.communityId, table.threadId], foreignColumns: [thread.communityId, thread.id] }),
  foreignKey({ columns: [table.communityId, table.authorId], foreignColumns: [membership.communityId, membership.id] }),
  uniqueIndex("reply_thread_id").on(table.communityId, table.threadId, table.id),
  index("reply_page").on(table.communityId, table.threadId, table.createdAt, table.id),
  uniqueIndex("reply_create_operation").on(table.communityId, table.threadId, table.authorId, table.createOperationKey),
]);

export const threadOutcome = sqliteTable("thread_outcome", {
  communityId: text("community_id").notNull(),
  threadId: text("thread_id").notNull(),
  replyId: text("reply_id").notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.threadId] }),
  foreignKey({ columns: [table.communityId, table.threadId], foreignColumns: [thread.communityId, thread.id] }),
  foreignKey({ columns: [table.communityId, table.threadId, table.replyId], foreignColumns: [reply.communityId, reply.threadId, reply.id] }),
]);

export const communityLogo = sqliteTable("community_logo", {
  communityId: text("community_id").primaryKey().references(() => community.id),
  storageKey: text("storage_key").notNull().unique(),
  uploaderId: text("uploader_id").notNull(),
}, (table) => [
  foreignKey({ columns: [table.communityId, table.uploaderId], foreignColumns: [membership.communityId, membership.id] }),
]);

export const meetup = sqliteTable("meetup", {
  id: text("id").primaryKey(),
  communityId: text("community_id").notNull(),
  organizerId: text("organizer_id").notNull(),
  createOperationKey: text("create_operation_key").notNull(),
  createFingerprint: text("create_fingerprint").notNull(),
  title: text("title").notNull(),
  description: text("description").notNull(),
  startAt: integer("start_at", { mode: "timestamp_ms" }).notNull(),
  planningZone: text("planning_zone").notNull(),
  durationMinutes: integer("duration_minutes").notNull(),
  mode: text("mode", { enum: ["in-person", "online", "hybrid"] }).notNull(),
  location: text("location").notNull(),
  meetingUrl: text("meeting_url").notNull(),
  arrivalNote: text("arrival_note").notNull().default(""),
  status: text("status", { enum: ["proposed", "confirmed", "cancelled"] }).notNull().default("proposed"),
  version: integer("version").notNull().default(1),
  proposalRevision: integer("proposal_revision").notNull().default(1),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => [
  unique("meetup_community_id").on(table.communityId, table.id),
  foreignKey({ columns: [table.communityId, table.organizerId], foreignColumns: [membership.communityId, membership.id] }),
  uniqueIndex("meetup_create_operation").on(table.communityId, table.organizerId, table.createOperationKey),
  index("meetup_page").on(table.communityId, table.startAt, table.id),
]);

export const meetupRsvp = sqliteTable("meetup_rsvp", {
  communityId: text("community_id").notNull(),
  meetupId: text("meetup_id").notNull(),
  memberId: text("member_id").notNull(),
  proposalRevision: integer("proposal_revision").notNull(),
  answer: text("answer", { enum: ["yes", "maybe", "no"] }),
  participationMode: text("participation_mode", { enum: ["in-person", "online"] }),
  shareAttendance: integer("share_attendance", { mode: "boolean" }).notNull(),
  version: integer("version").notNull(),
  // When a Yes becomes a Community Chat attendance notice; cleared if the answer leaves Yes first, or once handled.
  chatNoticeDueAt: integer("chat_notice_due_at", { mode: "timestamp_ms" }),
}, (table) => [
  index("meetup_rsvp_notice_due").on(table.chatNoticeDueAt).where(sql`${table.chatNoticeDueAt} is not null`),
  primaryKey({ columns: [table.communityId, table.meetupId, table.proposalRevision, table.memberId] }),
  foreignKey({ columns: [table.communityId, table.meetupId], foreignColumns: [meetup.communityId, meetup.id] }),
  foreignKey({ columns: [table.communityId, table.memberId], foreignColumns: [membership.communityId, membership.id] }),
]);

export const meetupMutation = sqliteTable("meetup_mutation", {
  communityId: text("community_id").notNull(),
  meetupId: text("meetup_id").notNull(),
  memberId: text("member_id").notNull(),
  operationKey: text("operation_key").notNull(),
  fingerprint: text("fingerprint").notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.meetupId, table.memberId, table.operationKey] }),
  foreignKey({ columns: [table.communityId, table.meetupId], foreignColumns: [meetup.communityId, meetup.id] }),
  foreignKey({ columns: [table.communityId, table.memberId], foreignColumns: [membership.communityId, membership.id] }),
]);

export const meetupFeedback = sqliteTable("meetup_feedback", {
  communityId: text("community_id").notNull(),
  meetupId: text("meetup_id").notNull(),
  authorId: text("author_id").notNull(),
  body: text("body").notNull(),
  version: integer("version").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.meetupId, table.authorId] }),
  foreignKey({ columns: [table.communityId, table.meetupId], foreignColumns: [meetup.communityId, meetup.id] }).onDelete("cascade"),
  foreignKey({ columns: [table.communityId, table.authorId], foreignColumns: [membership.communityId, membership.id] }),
]);

export const meetupChangeNotice = sqliteTable("meetup_change_notice", {
  communityId: text("community_id").notNull(),
  meetupId: text("meetup_id").notNull(),
  memberId: text("member_id").notNull(),
  version: integer("version").notNull(),
  change: text("change", { mode: "json" }).notNull(),
  changedAt: integer("changed_at", { mode: "timestamp_ms" }).notNull(),
  dismissedAt: integer("dismissed_at", { mode: "timestamp_ms" }),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.meetupId, table.memberId] }),
  foreignKey({ columns: [table.communityId, table.meetupId], foreignColumns: [meetup.communityId, meetup.id] }),
  foreignKey({ columns: [table.communityId, table.memberId], foreignColumns: [membership.communityId, membership.id] }),
  index("meetup_change_notice_delivery").on(table.communityId, table.memberId, table.dismissedAt, table.changedAt),
]);

export const meetupBallot = sqliteTable("meetup_ballot", {
  id: text("id").primaryKey(),
  communityId: text("community_id").notNull(),
  organizerId: text("organizer_id").notNull(),
  createOperationKey: text("create_operation_key").notNull(),
  createFingerprint: text("create_fingerprint").notNull(),
  title: text("title").notNull(),
  description: text("description").notNull(),
  planningZone: text("planning_zone").notNull(),
  durationMinutes: integer("duration_minutes").notNull(),
  mode: text("mode", { enum: ["in-person", "online", "hybrid"] }).notNull(),
  status: text("status", { enum: ["open", "converted", "cancelled"] }).notNull().default("open"),
  meetupId: text("meetup_id"),
  version: integer("version").notNull().default(1),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => [
  unique("meetup_ballot_community_id").on(table.communityId, table.id),
  foreignKey({ columns: [table.communityId, table.organizerId], foreignColumns: [membership.communityId, membership.id] }),
  foreignKey({ columns: [table.communityId, table.meetupId], foreignColumns: [meetup.communityId, meetup.id] }),
  uniqueIndex("meetup_ballot_create_operation").on(table.communityId, table.organizerId, table.createOperationKey),
  uniqueIndex("meetup_ballot_meetup").on(table.communityId, table.meetupId),
  index("meetup_ballot_open").on(table.communityId, table.status),
  check("meetup_ballot_conversion", sql`(${table.status} = 'converted') = (${table.meetupId} is not null)`),
]);

export const meetupBallotOption = sqliteTable("meetup_ballot_option", {
  id: text("id").primaryKey(),
  communityId: text("community_id").notNull(),
  ballotId: text("ballot_id").notNull(),
  startAt: integer("start_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => [
  unique("meetup_ballot_option_scope").on(table.communityId, table.ballotId, table.id),
  unique("meetup_ballot_option_start").on(table.communityId, table.ballotId, table.startAt),
  foreignKey({ columns: [table.communityId, table.ballotId], foreignColumns: [meetupBallot.communityId, meetupBallot.id] }),
]);

export const meetupBallotResponse = sqliteTable("meetup_ballot_response", {
  communityId: text("community_id").notNull(),
  ballotId: text("ballot_id").notNull(),
  memberId: text("member_id").notNull(),
  version: integer("version").notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.ballotId, table.memberId] }),
  foreignKey({ columns: [table.communityId, table.ballotId], foreignColumns: [meetupBallot.communityId, meetupBallot.id] }),
  foreignKey({ columns: [table.communityId, table.memberId], foreignColumns: [membership.communityId, membership.id] }),
]);

export const meetupBallotSelection = sqliteTable("meetup_ballot_selection", {
  communityId: text("community_id").notNull(),
  ballotId: text("ballot_id").notNull(),
  memberId: text("member_id").notNull(),
  optionId: text("option_id").notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.ballotId, table.memberId, table.optionId] }),
  foreignKey({
    columns: [table.communityId, table.ballotId, table.memberId],
    foreignColumns: [meetupBallotResponse.communityId, meetupBallotResponse.ballotId, meetupBallotResponse.memberId],
  }),
  foreignKey({
    columns: [table.communityId, table.ballotId, table.optionId],
    foreignColumns: [meetupBallotOption.communityId, meetupBallotOption.ballotId, meetupBallotOption.id],
  }),
  index("meetup_ballot_selection_option").on(table.communityId, table.ballotId, table.optionId),
]);

export const meetupBallotMutation = sqliteTable("meetup_ballot_mutation", {
  communityId: text("community_id").notNull(),
  ballotId: text("ballot_id").notNull(),
  memberId: text("member_id").notNull(),
  operationKey: text("operation_key").notNull(),
  fingerprint: text("fingerprint").notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.ballotId, table.memberId, table.operationKey] }),
  foreignKey({ columns: [table.communityId, table.ballotId], foreignColumns: [meetupBallot.communityId, meetupBallot.id] }),
  foreignKey({ columns: [table.communityId, table.memberId], foreignColumns: [membership.communityId, membership.id] }),
]);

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
}, (table) => [
  unique("chat_message_community_feed_id").on(table.communityId, table.feed, table.id),
  unique("chat_message_sequence").on(table.communityId, table.feed, table.sequence),
  foreignKey({ columns: [table.communityId, table.authorId], foreignColumns: [membership.communityId, membership.id] }),
  foreignKey({ columns: [table.communityId, table.feed, table.quoteMessageId], foreignColumns: [table.communityId, table.feed, table.id] }),
  uniqueIndex("chat_message_create_operation").on(table.communityId, table.feed, table.authorId, table.createOperationKey),
  index("chat_message_timeline").on(table.communityId, table.feed, table.sequence),
  index("chat_message_quote").on(table.communityId, table.feed, table.quoteMessageId),
  index("chat_message_pins").on(table.communityId, table.feed, table.pinnedAt, table.id),
  check("chat_message_notice_shape", sql`(${table.noticeKind} is null and ${table.noticeMeetupId} is null and ${table.noticeShared} is null)
    or (${table.noticeKind} = 'member-joined' and ${table.feed} = 'community' and ${table.body} is null and ${table.noticeMeetupId} is null and ${table.noticeShared} is null)
    or (${table.noticeKind} = 'meetup-attendance' and ${table.feed} = 'community' and ${table.body} is null and ${table.noticeMeetupId} is not null and ${table.noticeShared} is not null)`),
  // A membership has one join notice ever, and a member one live attendance notice per Meetup.
  uniqueIndex("chat_message_join_notice").on(table.communityId, table.authorId).where(sql`${table.noticeKind} = 'member-joined'`),
  // Finds a Meetup's notices when its title changes, or when it is rescheduled or cancelled.
  index("chat_message_notice_meetup").on(table.communityId, table.noticeMeetupId).where(sql`${table.noticeKind} = 'meetup-attendance'`),
  uniqueIndex("chat_message_attendance_notice").on(table.communityId, table.authorId, table.noticeMeetupId)
    .where(sql`${table.noticeKind} = 'meetup-attendance' and ${table.removedAt} is null`),
]);

// A photo uploaded for Community Chat. It is staged until a message claims it, and follows that message afterwards.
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
  foreignKey({ columns: [table.communityId, table.threadId], foreignColumns: [thread.communityId, thread.id] }),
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
  kind: text("kind", { enum: ["created", "edited", "removed", "quote-updated", "meetup-updated", "reaction-updated", "pin-updated"] }).notNull(),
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
  kind: text("kind", { enum: ["edit", "remove", "reaction", "pin"] }).notNull(),
  fingerprint: text("fingerprint").notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.feed, table.memberId, table.operationKey] }),
  foreignKey({ columns: [table.communityId, table.memberId], foreignColumns: [membership.communityId, membership.id] }),
  foreignKey({ columns: [table.communityId, table.feed, table.messageId], foreignColumns: [chatMessage.communityId, chatMessage.feed, chatMessage.id] }),
]);

export const chatModerationAction = sqliteTable("chat_moderation_action", {
  id: text("id").primaryKey(),
  communityId: text("community_id").notNull(),
  feed: text("feed", { enum: ["community", "announcements"] }).notNull(),
  messageId: text("message_id").notNull(),
  actorId: text("actor_id").notNull(),
  targetId: text("target_id").notNull(),
  reason: text("reason").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => [
  foreignKey({ columns: [table.communityId, table.actorId], foreignColumns: [membership.communityId, membership.id] }),
  foreignKey({ columns: [table.communityId, table.targetId], foreignColumns: [membership.communityId, membership.id] }),
  foreignKey({ columns: [table.communityId, table.feed, table.messageId], foreignColumns: [chatMessage.communityId, chatMessage.feed, chatMessage.id] }),
  index("chat_moderation_message").on(table.communityId, table.feed, table.messageId),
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
  audience: text("audience", { enum: ["owners", "staff"] }).notNull(),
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

// One row per platform staff review request, kept for as long as the report record.
export const staffAccessLog = sqliteTable("staff_access_log", {
  id: text("id").primaryKey(),
  staffAccountId: text("staff_account_id").notNull().references(() => user.id),
  reportId: text("report_id").references(() => chatMessageReport.id),
  directReportId: text("direct_report_id").references(() => directMessageReport.id),
  action: text("action", { enum: ["list", "view", "resolve"] }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => [index("staff_access_log_staff").on(table.staffAccountId, table.createdAt)]);

// A private 1:1 conversation between two memberships of one community. The pair is stored in a fixed
// order (low < high) so each unordered pair has exactly one conversation. Direct messages live only in these
// tables, so no shared-feed query can return one.
export const directConversation = sqliteTable("direct_conversation", {
  id: text("id").primaryKey(),
  communityId: text("community_id").notNull(),
  lowMemberId: text("low_member_id").notNull(),
  highMemberId: text("high_member_id").notNull(),
  createdById: text("created_by_id").notNull(),
  createOperationKey: text("create_operation_key").notNull(),
  createFingerprint: text("create_fingerprint").notNull(),
  messageHead: integer("message_head").notNull().default(0),
  changeHead: integer("change_head").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  lastActivityAt: integer("last_activity_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => [
  unique("direct_conversation_community_id").on(table.communityId, table.id),
  unique("direct_conversation_pair").on(table.communityId, table.lowMemberId, table.highMemberId),
  check("direct_conversation_ordered_pair", sql`${table.lowMemberId} < ${table.highMemberId}`),
  check("direct_conversation_creator", sql`${table.createdById} in (${table.lowMemberId}, ${table.highMemberId})`),
  foreignKey({ columns: [table.communityId, table.lowMemberId], foreignColumns: [membership.communityId, membership.id] }),
  foreignKey({ columns: [table.communityId, table.highMemberId], foreignColumns: [membership.communityId, membership.id] }),
  uniqueIndex("direct_conversation_create_operation").on(table.communityId, table.createdById, table.createOperationKey),
  index("direct_conversation_high_member").on(table.communityId, table.highMemberId),
  index("direct_conversation_created").on(table.communityId, table.createdById, table.createdAt),
]);

export const directMessage = sqliteTable("direct_message", {
  id: text("id").primaryKey(),
  communityId: text("community_id").notNull(),
  conversationId: text("conversation_id").notNull(),
  authorId: text("author_id").notNull(),
  createOperationKey: text("create_operation_key").notNull(),
  createFingerprint: text("create_fingerprint").notNull(),
  sequence: integer("sequence").notNull(),
  version: integer("version").notNull().default(1),
  reactionRevision: integer("reaction_revision").notNull().default(0),
  body: text("body"),
  quoteMessageId: text("quote_message_id"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  removedAt: integer("removed_at", { mode: "timestamp_ms" }),
}, (table) => [
  unique("direct_message_conversation_id").on(table.communityId, table.conversationId, table.id),
  unique("direct_message_sequence").on(table.communityId, table.conversationId, table.sequence),
  foreignKey({ columns: [table.communityId, table.conversationId], foreignColumns: [directConversation.communityId, directConversation.id] }),
  foreignKey({ columns: [table.communityId, table.authorId], foreignColumns: [membership.communityId, membership.id] }),
  foreignKey({ columns: [table.communityId, table.conversationId, table.quoteMessageId], foreignColumns: [table.communityId, table.conversationId, table.id] }),
  uniqueIndex("direct_message_create_operation").on(table.communityId, table.conversationId, table.authorId, table.createOperationKey),
  index("direct_message_quote").on(table.communityId, table.conversationId, table.quoteMessageId),
]);

export const directMessageReaction = sqliteTable("direct_message_reaction", {
  communityId: text("community_id").notNull(),
  conversationId: text("conversation_id").notNull(),
  messageId: text("message_id").notNull(),
  memberId: text("member_id").notNull(),
  emoji: text("emoji", { enum: chatEmojis }).notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.conversationId, table.messageId, table.emoji, table.memberId] }),
  check("direct_message_reaction_emoji", sql.raw(`"emoji" in (${chatEmojis.map((emoji) => `'${emoji}'`).join(", ")})`)),
  foreignKey({ columns: [table.communityId, table.conversationId, table.messageId], foreignColumns: [directMessage.communityId, directMessage.conversationId, directMessage.id] }),
  foreignKey({ columns: [table.communityId, table.memberId], foreignColumns: [membership.communityId, membership.id] }),
]);

export const directMessageChange = sqliteTable("direct_message_change", {
  communityId: text("community_id").notNull(),
  conversationId: text("conversation_id").notNull(),
  cursor: integer("cursor").notNull(),
  kind: text("kind", { enum: ["created", "edited", "removed", "reaction-updated"] }).notNull(),
  messageId: text("message_id").notNull(),
  messageVersion: integer("message_version").notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.conversationId, table.cursor] }),
  foreignKey({ columns: [table.communityId, table.conversationId], foreignColumns: [directConversation.communityId, directConversation.id] }),
  foreignKey({ columns: [table.communityId, table.conversationId, table.messageId], foreignColumns: [directMessage.communityId, directMessage.conversationId, directMessage.id] }),
  index("direct_message_change_message").on(table.communityId, table.conversationId, table.messageId),
]);

// Private to the participant: how far they have read, whether they muted the conversation.
export const directReadPosition = sqliteTable("direct_read_position", {
  communityId: text("community_id").notNull(),
  conversationId: text("conversation_id").notNull(),
  memberId: text("member_id").notNull(),
  sequence: integer("sequence").notNull().default(0),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.conversationId, table.memberId] }),
  foreignKey({ columns: [table.communityId, table.conversationId], foreignColumns: [directConversation.communityId, directConversation.id] }),
  foreignKey({ columns: [table.communityId, table.memberId], foreignColumns: [membership.communityId, membership.id] }),
]);

export const directMute = sqliteTable("direct_mute", {
  communityId: text("community_id").notNull(),
  conversationId: text("conversation_id").notNull(),
  memberId: text("member_id").notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.conversationId, table.memberId] }),
  foreignKey({ columns: [table.communityId, table.conversationId], foreignColumns: [directConversation.communityId, directConversation.id] }),
  foreignKey({ columns: [table.communityId, table.memberId], foreignColumns: [membership.communityId, membership.id] }),
]);

// A block set by one participant. While any block exists in a conversation, neither participant can send.
export const directBlock = sqliteTable("direct_block", {
  communityId: text("community_id").notNull(),
  conversationId: text("conversation_id").notNull(),
  blockerId: text("blocker_id").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.conversationId, table.blockerId] }),
  foreignKey({ columns: [table.communityId, table.conversationId], foreignColumns: [directConversation.communityId, directConversation.id] }),
  foreignKey({ columns: [table.communityId, table.blockerId], foreignColumns: [membership.communityId, membership.id] }),
]);

export const directMutation = sqliteTable("direct_mutation", {
  communityId: text("community_id").notNull(),
  conversationId: text("conversation_id").notNull(),
  memberId: text("member_id").notNull(),
  messageId: text("message_id").notNull(),
  operationKey: text("operation_key").notNull(),
  kind: text("kind", { enum: ["edit", "remove", "reaction"] }).notNull(),
  fingerprint: text("fingerprint").notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.conversationId, table.memberId, table.operationKey] }),
  foreignKey({ columns: [table.communityId, table.memberId], foreignColumns: [membership.communityId, membership.id] }),
  foreignKey({ columns: [table.communityId, table.conversationId, table.messageId], foreignColumns: [directMessage.communityId, directMessage.conversationId, directMessage.id] }),
]);

// A member report about one direct message. It mirrors chat_message_report, and the review flows read both
// tables together. The evidence is the one message's text, stored apart from it so removal does not erase it.
export const directMessageReport = sqliteTable("direct_message_report", {
  id: text("id").primaryKey(),
  communityId: text("community_id").notNull(),
  conversationId: text("conversation_id").notNull(),
  messageId: text("message_id").notNull(),
  messageVersion: integer("message_version").notNull(),
  reporterId: text("reporter_id").notNull(),
  reportedId: text("reported_id").notNull(),
  audience: text("audience", { enum: ["owners", "staff"] }).notNull(),
  operationKey: text("operation_key").notNull(),
  fingerprint: text("fingerprint").notNull(),
  evidenceText: text("evidence_text"),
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
  check("direct_message_report_outcome", sql`${table.outcome} is null or ${table.outcome} <> 'message-removed'`),
  foreignKey({ columns: [table.communityId, table.conversationId, table.messageId], foreignColumns: [directMessage.communityId, directMessage.conversationId, directMessage.id] }),
  foreignKey({ columns: [table.communityId, table.reporterId], foreignColumns: [membership.communityId, membership.id] }),
  foreignKey({ columns: [table.communityId, table.reportedId], foreignColumns: [membership.communityId, membership.id] }),
  foreignKey({ columns: [table.communityId, table.resolverId], foreignColumns: [membership.communityId, membership.id] }),
  uniqueIndex("direct_message_report_operation").on(table.communityId, table.reporterId, table.operationKey),
  uniqueIndex("direct_message_report_open").on(table.communityId, table.messageId, table.reporterId).where(sql`${table.status} = 'open'`),
  index("direct_message_report_review").on(table.communityId, table.submittedAt, table.id),
  index("direct_message_report_reporter").on(table.communityId, table.reporterId, table.submittedAt),
  index("direct_message_report_expiry").on(table.expiresAt),
]);

export const profileDateSettings = sqliteTable("profile_date_settings", {
  communityId: text("community_id").primaryKey().references(() => community.id, { onDelete: "cascade" }),
  revision: integer("revision").notNull(),
});

export const profileDateSection = sqliteTable("profile_date_section", {
  id: text("id").primaryKey(),
  communityId: text("community_id").notNull().references(() => profileDateSettings.communityId, { onDelete: "cascade" }),
  parentId: text("parent_id"),
  name: text("name").notNull(),
  icon: text("icon", { enum: profileSectionIcons }),
  position: integer("position").notNull(),
}, (table) => [
  unique("profile_date_section_community_id").on(table.communityId, table.id),
  foreignKey({ columns: [table.communityId, table.parentId], foreignColumns: [table.communityId, table.id] }),
]);

export const profileDateField = sqliteTable("profile_date_field", {
  id: text("id").primaryKey(),
  communityId: text("community_id").notNull().references(() => profileDateSettings.communityId, { onDelete: "cascade" }),
  sectionId: text("section_id"),
  name: text("name").notNull(),
  helpText: text("help_text").notNull(),
  type: text("type", { enum: ["date", "choice", "text", "link", "phone", "email"] }).notNull().default("date"),
  // The fixed-at-creation setting, which has no database constraint: a date stores "month-day" or "full-date",
  // a choice "single" or "multiple", a text "short" or "multiline", a link "https", and a phone or email "none".
  // Only choice, text, and link fields can be community-visible.
  format: text("format", { enum: ["month-day", "full-date", "single", "multiple", "short", "multiline", "https", "none"] }).notNull(),
  archived: integer("archived", { mode: "boolean" }).notNull(),
  // Members missing a required value are nudged, never blocked.
  required: integer("required", { mode: "boolean" }).notNull().default(false),
  sharing: text("sharing", { enum: ["only-me", "selected-members", "member-chooses", "selected-or-community", "community-visible"] }).notNull().default("member-chooses"),
  position: integer("position").notNull(),
}, (table) => [
  unique("profile_date_field_community_id").on(table.communityId, table.id),
  foreignKey({ columns: [table.communityId, table.sectionId], foreignColumns: [profileDateSection.communityId, profileDateSection.id] }),
]);

export const profileDateEntry = sqliteTable("profile_date_entry", {
  communityId: text("community_id").notNull(),
  membershipId: text("membership_id").notNull(),
  fieldId: text("field_id").notNull(),
  value: text("value"),
  shared: integer("shared", { mode: "boolean" }).notNull(),
  version: integer("version").notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.membershipId, table.fieldId] }),
  foreignKey({ columns: [table.communityId, table.membershipId], foreignColumns: [membership.communityId, membership.id] })
    .onDelete("cascade"),
  foreignKey({ columns: [table.communityId, table.fieldId], foreignColumns: [profileDateField.communityId, profileDateField.id] })
    .onDelete("cascade"),
  index("profile_date_entry_field").on(table.communityId, table.fieldId),
]);

/** The required fields a member was missing when they dismissed the Home card. */
export const profileRequiredDismissal = sqliteTable("profile_required_dismissal", {
  communityId: text("community_id").notNull(),
  membershipId: text("membership_id").notNull(),
  fieldId: text("field_id").notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.membershipId, table.fieldId] }),
  foreignKey({ columns: [table.communityId, table.membershipId], foreignColumns: [membership.communityId, membership.id] })
    .onDelete("cascade"),
  foreignKey({ columns: [table.communityId, table.fieldId], foreignColumns: [profileDateField.communityId, profileDateField.id] })
    .onDelete("cascade"),
]);

export const accountUsualTimes = sqliteTable("account_usual_times", {
  accountId: text("account_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  slots: text("slots").notNull(),
  checkedAt: integer("checked_at", { mode: "timestamp_ms" }).notNull(),
});

export const profileDateGrant = sqliteTable("profile_date_grant", {
  communityId: text("community_id").notNull(),
  membershipId: text("membership_id").notNull(),
  fieldId: text("field_id").notNull(),
  recipientId: text("recipient_id").notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.membershipId, table.fieldId, table.recipientId] }),
  foreignKey({
    columns: [table.communityId, table.membershipId, table.fieldId],
    foreignColumns: [profileDateEntry.communityId, profileDateEntry.membershipId, profileDateEntry.fieldId],
  }).onDelete("cascade"),
  foreignKey({ columns: [table.communityId, table.recipientId], foreignColumns: [membership.communityId, membership.id] })
    .onDelete("cascade"),
  check("profile_date_grant_not_self", sql`${table.membershipId} <> ${table.recipientId}`),
  index("profile_date_grant_recipient").on(table.communityId, table.recipientId),
]);

export const profileFieldOption = sqliteTable("profile_field_option", {
  id: text("id").primaryKey(),
  communityId: text("community_id").notNull(),
  fieldId: text("field_id").notNull(),
  label: text("label").notNull(),
  position: integer("position").notNull(),
}, (table) => [
  foreignKey({ columns: [table.communityId, table.fieldId], foreignColumns: [profileDateField.communityId, profileDateField.id] })
    .onDelete("cascade"),
  unique("profile_field_option_field_id").on(table.communityId, table.fieldId, table.id),
]);

export const profileFieldChoice = sqliteTable("profile_field_choice", {
  communityId: text("community_id").notNull(),
  membershipId: text("membership_id").notNull(),
  fieldId: text("field_id").notNull(),
  optionId: text("option_id").notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.membershipId, table.fieldId, table.optionId] }),
  foreignKey({
    columns: [table.communityId, table.membershipId, table.fieldId],
    foreignColumns: [profileDateEntry.communityId, profileDateEntry.membershipId, profileDateEntry.fieldId],
  }).onDelete("cascade"),
  foreignKey({
    columns: [table.communityId, table.fieldId, table.optionId],
    foreignColumns: [profileFieldOption.communityId, profileFieldOption.fieldId, profileFieldOption.id],
  }).onDelete("cascade"),
  index("profile_field_choice_option").on(table.communityId, table.fieldId, table.optionId),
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

export const threadMention = sqliteTable("thread_mention", {
  communityId: text("community_id").notNull(),
  threadId: text("thread_id").notNull(),
  start: integer("start_offset").notNull(),
  end: integer("end_offset").notNull(),
  memberId: text("member_id").notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.threadId, table.start] }),
  check("thread_mention_span", sql`${table.start} >= 0 and ${table.end} > ${table.start}`),
  foreignKey({ columns: [table.communityId, table.threadId], foreignColumns: [thread.communityId, thread.id] }),
  foreignKey({ columns: [table.communityId, table.memberId], foreignColumns: [membership.communityId, membership.id] }),
  index("thread_mention_member").on(table.communityId, table.memberId),
]);

export const replyMention = sqliteTable("reply_mention", {
  communityId: text("community_id").notNull(),
  threadId: text("thread_id").notNull(),
  replyId: text("reply_id").notNull(),
  start: integer("start_offset").notNull(),
  end: integer("end_offset").notNull(),
  memberId: text("member_id").notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.threadId, table.replyId, table.start] }),
  check("reply_mention_span", sql`${table.start} >= 0 and ${table.end} > ${table.start}`),
  foreignKey({ columns: [table.communityId, table.threadId, table.replyId], foreignColumns: [reply.communityId, reply.threadId, reply.id] }),
  foreignKey({ columns: [table.communityId, table.memberId], foreignColumns: [membership.communityId, membership.id] }),
  index("reply_mention_member").on(table.communityId, table.memberId),
]);
