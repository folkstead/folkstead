import { sql } from "drizzle-orm";
import { sqliteTable, integer, text, index, unique, uniqueIndex, foreignKey, primaryKey, check } from "drizzle-orm/sqlite-core";
import { membership } from "#platform/api/schema";
import type { CreateMeetup } from "#contracts/meetup";

export type MeetupSeriesTemplate = Pick<CreateMeetup, "title" | "description" | "mode" | "location" | "meetingUrl" | "arrivalNote">;

export const meetupSeries = sqliteTable("meetup_series", {
  id: text("id").primaryKey(),
  communityId: text("community_id").notNull(),
  organizerId: text("organizer_id").notNull(),
  planningZone: text("planning_zone").notNull(),
  firstDate: text("first_date"),
  nextOrdinal: integer("next_ordinal").notNull().default(0),
  stopBeforeOrdinal: integer("stop_before_ordinal"),
}, (table) => [
  unique("meetup_series_community_id").on(table.communityId, table.id),
  foreignKey({ columns: [table.communityId, table.organizerId], foreignColumns: [membership.communityId, membership.id] }),
  check("meetup_series_next_ordinal", sql`${table.nextOrdinal} >= 0 and ${table.nextOrdinal} = cast(${table.nextOrdinal} as integer)`),
  check("meetup_series_stop_ordinal", sql`${table.stopBeforeOrdinal} >= 0 and ${table.stopBeforeOrdinal} = cast(${table.stopBeforeOrdinal} as integer)`),
]);

// Each rule starts at fromOrdinal and ends just before the next rule's fromOrdinal, if any.
export const meetupSeriesRule = sqliteTable("meetup_series_rule", {
  communityId: text("community_id").notNull(),
  seriesId: text("series_id").notNull(),
  fromOrdinal: integer("from_ordinal").notNull(),
  localStart: text("local_start").notNull(),
  frequency: text("frequency", { enum: ["daily", "weekly", "monthly"] }).notNull(),
  // Sunday = 0. Positions 1–4 count from the start of the month, -1 means last.
  monthlyWeekday: integer("monthly_weekday"),
  monthlyPosition: integer("monthly_position"),
  durationMinutes: integer("duration_minutes").notNull(),
  endDate: text("end_date"),
  // Rules created before date persistence can remain without a proposal template.
  template: text("template", { mode: "json" }).$type<MeetupSeriesTemplate>(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.seriesId, table.fromOrdinal] }),
  foreignKey({ columns: [table.communityId, table.seriesId], foreignColumns: [meetupSeries.communityId, meetupSeries.id] }),
  check("meetup_series_rule_ordinal", sql`${table.fromOrdinal} >= 0 and ${table.fromOrdinal} = cast(${table.fromOrdinal} as integer)`),
  check("meetup_series_rule_frequency", sql`
    (${table.frequency} in ('daily', 'weekly') and ${table.monthlyWeekday} is null and ${table.monthlyPosition} is null)
    or (${table.frequency} = 'monthly'
      and ${table.monthlyWeekday} is not null and ${table.monthlyWeekday} in (0, 1, 2, 3, 4, 5, 6)
      and ${table.monthlyPosition} is not null and ${table.monthlyPosition} in (1, 2, 3, 4, -1))`),
  check("meetup_series_rule_duration", sql`${table.durationMinutes} between 1 and 1440 and ${table.durationMinutes} = cast(${table.durationMinutes} as integer)`),
]);

export const meetupSeriesCancellation = sqliteTable("meetup_series_cancellation", {
  communityId: text("community_id").notNull(),
  seriesId: text("series_id").notNull(),
  ordinal: integer("ordinal").notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.seriesId, table.ordinal] }),
  foreignKey({ columns: [table.communityId, table.seriesId], foreignColumns: [meetupSeries.communityId, meetupSeries.id] }),
  check("meetup_series_cancellation_ordinal", sql`${table.ordinal} >= 0 and ${table.ordinal} = cast(${table.ordinal} as integer)`),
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
  photosOpen: integer("photos_open", { mode: "boolean" }).notNull().default(true),
  status: text("status", { enum: ["proposed", "confirmed", "cancelled"] }).notNull().default("proposed"),
  version: integer("version").notNull().default(1),
  proposalRevision: integer("proposal_revision").notNull().default(1),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  // The migration also enforces the community match and freezes the identity once assigned.
  seriesId: text("series_id").references(() => meetupSeries.id),
  seriesOrdinal: integer("series_ordinal"),
}, (table) => [
  unique("meetup_community_id").on(table.communityId, table.id),
  foreignKey({ columns: [table.communityId, table.organizerId], foreignColumns: [membership.communityId, membership.id] }),
  uniqueIndex("meetup_create_operation").on(table.communityId, table.organizerId, table.createOperationKey),
  index("meetup_page").on(table.communityId, table.startAt, table.id),
  uniqueIndex("meetup_series_ordinal").on(table.communityId, table.seriesId, table.seriesOrdinal).where(sql`${table.seriesId} is not null`),
  check("meetup_series_identity", sql`(${table.seriesId} is null and ${table.seriesOrdinal} is null) or
    (${table.seriesId} is not null and ${table.seriesOrdinal} is not null and
      ${table.seriesOrdinal} >= 0 and ${table.seriesOrdinal} = cast(${table.seriesOrdinal} as integer))`),
]);

// The upload id is also the claim id in the protected photo store.
export const meetupPhoto = sqliteTable("meetup_photo", {
  id: text("id").primaryKey(),
  communityId: text("community_id").notNull(),
  meetupId: text("meetup_id").notNull(),
  uploaderId: text("uploader_id").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  removedAt: integer("removed_at", { mode: "timestamp_ms" }),
}, (table) => [
  foreignKey({ columns: [table.communityId, table.meetupId], foreignColumns: [meetup.communityId, meetup.id] }).onDelete("cascade"),
  foreignKey({ columns: [table.communityId, table.uploaderId], foreignColumns: [membership.communityId, membership.id] }),
  index("meetup_photo_gallery").on(table.communityId, table.meetupId, table.createdAt, table.id),
]);

export const meetupRsvp = sqliteTable("meetup_rsvp", {
  communityId: text("community_id").notNull(),
  meetupId: text("meetup_id").notNull(),
  memberId: text("member_id").notNull(),
  proposalRevision: integer("proposal_revision").notNull(),
  answer: text("answer", { enum: ["yes", "maybe", "no"] }),
  participationMode: text("participation_mode", { enum: ["in-person", "online"] }),
  // Why a No was given. Only counted for the organizer and owners, never shown with a name.
  declineReason: text("decline_reason", { enum: ["time", "place", "not-this-time"] }),
  version: integer("version").notNull(),
  // Whether the choice to share a name was available when this No was first saved. Older replies never have it.
  nameShareOffered: integer("name_share_offered", { mode: "boolean" }).notNull().default(false),
  // The organizer membership the member chose to show their name to, on this No only. Null is unnamed.
  nameSharedWith: text("name_shared_with"),
  // When a Yes becomes a Community Chat attendance notice; cleared if the answer leaves Yes first, or once handled.
  chatNoticeDueAt: integer("chat_notice_due_at", { mode: "timestamp_ms" }),
}, (table) => [
  index("meetup_rsvp_notice_due").on(table.chatNoticeDueAt).where(sql`${table.chatNoticeDueAt} is not null`),
  primaryKey({ columns: [table.communityId, table.meetupId, table.proposalRevision, table.memberId] }),
  foreignKey({ columns: [table.communityId, table.meetupId], foreignColumns: [meetup.communityId, meetup.id] }),
  foreignKey({ columns: [table.communityId, table.memberId], foreignColumns: [membership.communityId, membership.id] }),
]);

/** Whether a member's name shows on Meetups they attend, per community membership. A missing row means shown. */
export const meetupAttendanceSharing = sqliteTable("meetup_attendance_sharing", {
  communityId: text("community_id").notNull(),
  memberId: text("member_id").notNull(),
  shown: integer("shown", { mode: "boolean" }).notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.memberId] }),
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

/**
 * A member's optional, named alternative start time for one Meetup revision, visible only to the organizer.
 * Separate from RSVPs and decline reasons. A withdrawn row keeps its version with a null startAt so stale writes cannot restore it.
 */
export const meetupTimeSuggestion = sqliteTable("meetup_time_suggestion", {
  communityId: text("community_id").notNull(),
  meetupId: text("meetup_id").notNull(),
  proposalRevision: integer("proposal_revision").notNull(),
  memberId: text("member_id").notNull(),
  startAt: integer("start_at", { mode: "timestamp_ms" }),
  version: integer("version").notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.meetupId, table.proposalRevision, table.memberId] }),
  foreignKey({ columns: [table.communityId, table.meetupId], foreignColumns: [meetup.communityId, meetup.id] }).onDelete("cascade"),
  foreignKey({ columns: [table.communityId, table.memberId], foreignColumns: [membership.communityId, membership.id] }).onDelete("cascade"),
  index("meetup_time_suggestion_member").on(table.communityId, table.memberId),
]);

export const meetupWelcomeOffer = sqliteTable("meetup_welcome_offer", {
  id: text("id").primaryKey(),
  communityId: text("community_id").notNull(),
  meetupId: text("meetup_id").notNull(),
  memberId: text("member_id").notNull(),
  proposalRevision: integer("proposal_revision").notNull(),
}, (table) => [
  unique("meetup_welcome_offer_member").on(table.communityId, table.meetupId, table.memberId),
  index("meetup_welcome_offer_access").on(table.communityId, table.memberId),
  foreignKey({ columns: [table.communityId, table.meetupId], foreignColumns: [meetup.communityId, meetup.id] }).onDelete("cascade"),
  foreignKey({ columns: [table.communityId, table.memberId], foreignColumns: [membership.communityId, membership.id] }),
]);

export const meetupWelcomeRequest = sqliteTable("meetup_welcome_request", {
  id: text("id").primaryKey(),
  communityId: text("community_id").notNull(),
  meetupId: text("meetup_id").notNull(),
  requesterId: text("requester_id").notNull(),
  volunteerId: text("volunteer_id").notNull(),
  proposalRevision: integer("proposal_revision").notNull(),
  status: text("status", { enum: ["pending", "accepted", "declined", "ended", "requester-cancelled", "volunteer-withdrew", "superseded"] }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
}, (table) => [
  check("meetup_welcome_different_members", sql`${table.requesterId} <> ${table.volunteerId}`),
  uniqueIndex("meetup_welcome_active_request").on(table.communityId, table.meetupId, table.requesterId)
    .where(sql`${table.status} in ('pending', 'accepted')`),
  uniqueIndex("meetup_welcome_accepted_request").on(table.communityId, table.meetupId, table.volunteerId)
    .where(sql`${table.status} = 'accepted'`),
  index("meetup_welcome_requester").on(table.communityId, table.requesterId, table.meetupId),
  index("meetup_welcome_volunteer").on(table.communityId, table.volunteerId, table.meetupId),
  foreignKey({ columns: [table.communityId, table.meetupId], foreignColumns: [meetup.communityId, meetup.id] }).onDelete("cascade"),
  foreignKey({ columns: [table.communityId, table.requesterId], foreignColumns: [membership.communityId, membership.id] }),
  foreignKey({ columns: [table.communityId, table.volunteerId], foreignColumns: [membership.communityId, membership.id] }),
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
export const activityIdea = sqliteTable("activity_idea", {
  id: text("id").primaryKey(),
  communityId: text("community_id").notNull(),
  authorId: text("author_id").notNull(),
  organizerId: text("organizer_id"),
  title: text("title").notNull(),
  description: text("description").notNull(),
  version: integer("version").notNull().default(1),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  closedAt: integer("closed_at", { mode: "timestamp_ms" }),
  meetupId: text("meetup_id"),
  createOperationKey: text("create_operation_key").notNull(),
  createFingerprint: text("create_fingerprint").notNull(),
}, (table) => [
  unique("activity_idea_community_id").on(table.communityId, table.id),
  foreignKey({ columns: [table.communityId, table.authorId], foreignColumns: [membership.communityId, membership.id] }),
  foreignKey({ columns: [table.communityId, table.organizerId], foreignColumns: [membership.communityId, membership.id] }),
  foreignKey({ columns: [table.communityId, table.meetupId], foreignColumns: [meetup.communityId, meetup.id] }),
  uniqueIndex("activity_idea_create_operation").on(table.communityId, table.authorId, table.createOperationKey),
  uniqueIndex("activity_idea_meetup").on(table.communityId, table.meetupId),
  index("activity_idea_expiry").on(table.communityId, table.closedAt, table.expiresAt),
]);

export const activityIdeaInterest = sqliteTable("activity_idea_interest", {
  communityId: text("community_id").notNull(),
  ideaId: text("idea_id").notNull(),
  memberId: text("member_id").notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.ideaId, table.memberId] }),
  foreignKey({ columns: [table.communityId, table.ideaId], foreignColumns: [activityIdea.communityId, activityIdea.id] }).onDelete("cascade"),
  foreignKey({ columns: [table.communityId, table.memberId], foreignColumns: [membership.communityId, membership.id] }),
  index("activity_idea_interest_member").on(table.communityId, table.memberId),
]);

export const quickInvite = sqliteTable("quick_invite", {
  id: text("id").primaryKey(),
  communityId: text("community_id").notNull(),
  organizerId: text("organizer_id").notNull(),
  createOperationKey: text("create_operation_key").notNull(),
  createFingerprint: text("create_fingerprint").notNull(),
  title: text("title").notNull(),
  startAt: integer("start_at", { mode: "timestamp_ms" }).notNull(),
  mode: text("mode", { enum: ["in-person", "online"] }).notNull(),
  place: text("place").notNull(),
  address: text("address").notNull(),
  version: integer("version").notNull().default(1),
  cancelledAt: integer("cancelled_at", { mode: "timestamp_ms" }),
}, (table) => [
  unique("quick_invite_community_id").on(table.communityId, table.id),
  foreignKey({ columns: [table.communityId, table.organizerId], foreignColumns: [membership.communityId, membership.id] }).onDelete("cascade"),
  unique("quick_invite_create_operation").on(table.communityId, table.organizerId, table.createOperationKey),
  index("quick_invite_start").on(table.communityId, table.startAt, table.id),
]);

export const quickInviteInterest = sqliteTable("quick_invite_interest", {
  communityId: text("community_id").notNull(),
  inviteId: text("invite_id").notNull(),
  memberId: text("member_id").notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.inviteId, table.memberId] }),
  foreignKey({ columns: [table.communityId, table.inviteId], foreignColumns: [quickInvite.communityId, quickInvite.id] }).onDelete("cascade"),
  foreignKey({ columns: [table.communityId, table.memberId], foreignColumns: [membership.communityId, membership.id] }).onDelete("cascade"),
  index("quick_invite_interest_member").on(table.communityId, table.memberId),
]);

export const quickInviteMutation = sqliteTable("quick_invite_mutation", {
  communityId: text("community_id").notNull(),
  inviteId: text("invite_id").notNull(),
  memberId: text("member_id").notNull(),
  operationKey: text("operation_key").notNull(),
  fingerprint: text("fingerprint").notNull(),
}, (table) => [
  primaryKey({ columns: [table.communityId, table.inviteId, table.memberId, table.operationKey] }),
  foreignKey({ columns: [table.communityId, table.inviteId], foreignColumns: [quickInvite.communityId, quickInvite.id] }).onDelete("cascade"),
  foreignKey({ columns: [table.communityId, table.memberId], foreignColumns: [membership.communityId, membership.id] }).onDelete("cascade"),
]);
