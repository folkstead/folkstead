// Communities contracts: the Communities Dashboard, the overview that Your Communities and the community switcher show, and a community's Home.
import { z } from "zod";
import { celebrationMilestoneSchema } from "#contracts/chat";
import { communityLogoVersionSchema, communityThemeSchema } from "#contracts/community";
import { meetupAnswerSchema, meetupDetailSchema, meetupSummarySchema, sharedMeetupViewerSchema } from "#contracts/meetup";
import { memberReminderSchema } from "#contracts/member-reminders";

/** The most Meetups the dashboard lists in each section. Its totals count the rest. */
export const dashboardMeetupLimit = 20;

/** What a dashboard row shows of its community: the name to read, the slug to link, and the mark (palette plus logo, as in a community). */
const dashboardCommunityShape = {
  communityId: z.uuid(),
  communityName: z.string(),
  communitySlug: z.string(),
  communityTheme: communityThemeSchema,
  communityHasLogo: z.boolean(),
  communityLogoVersion: communityLogoVersionSchema.optional(),
};

const dashboardReplySchema = sharedMeetupViewerSchema.pick({ proposalRevision: true, replyVersion: true, canRsvp: true }).extend({
  claim: z.string().regex(/^[a-f0-9]{64}$/), mode: meetupSummarySchema.shape.mode, namesOn: z.boolean(),
}).strict();

/** The optional fields, here and in the totals below, are absent only from a server older than the page. The server always sends them, and `viewerIsOrganizer` when it is true. */
const dashboardMeetupSchema = meetupSummarySchema.pick({ id: true, title: true, startAt: true }).extend({
  durationMinutes: meetupSummarySchema.shape.durationMinutes.optional(),
  /** The member's answer to the current proposal, null when they have not given one. */
  ownAnswer: meetupAnswerSchema.nullable().optional(),
  /** Present only when the member organizes this Meetup. */
  viewerIsOrganizer: z.literal(true).optional(),
  reply: dashboardReplySchema.optional(),
  ...dashboardCommunityShape,
}).strict();

/** Only a scoped reply read carries the viewer's private choices. */
export const dashboardReplyDetailSchema = meetupDetailSchema.pick({ ownRsvp: true }).extend({
  ownAttendanceShown: z.boolean().optional(),
  row: dashboardMeetupSchema.extend({ reply: dashboardReplySchema }),
}).strict();
export type DashboardReplyDetail = z.infer<typeof dashboardReplyDetailSchema>;

const dashboardCommunitySchema = z.strictObject(dashboardCommunityShape);

/** The whole Communities Dashboard in one response: Meetups, then the communities with unread Announcements and unread Community Chat. */
export const communitiesDashboardSchema = z.strictObject({
  hasCommunities: z.boolean(),
  /** The next confirmed Meetups, and how many there are beyond the limit too. */
  upcoming: z.array(dashboardMeetupSchema).max(dashboardMeetupLimit),
  upcomingTotal: z.int().nonnegative().optional(),
  /** The next proposals the member has not answered, and how many there are beyond the limit too. */
  needsReply: z.array(dashboardMeetupSchema).max(dashboardMeetupLimit),
  needsReplyTotal: z.int().nonnegative().optional(),
  unreadAnnouncements: z.array(dashboardCommunitySchema),
  unreadCommunityChat: z.array(dashboardCommunitySchema),
});

/** What waits for the member in each of their active communities, by name: a row on Your Communities and in the switcher. It carries no names or titles. */
export const communitiesOverviewSchema = z.array(z.strictObject({
  communityId: z.uuid(),
  /** Unread Announcements and Community Chat together. */
  unread: z.int().nonnegative(),
  /** The proposals the member has not answered. Across communities they add up to the dashboard's `needsReplyTotal`. */
  needsReply: z.int().nonnegative(),
  /** When the next confirmed Meetup starts. */
  nextStartAt: z.iso.datetime().nullable(),
}));

export const communityActivityLimit = 30;
export const communityActivityWindowMs = 30 * 24 * 60 * 60 * 1_000;
export const announcementExcerptLength = 160;

const activityShape = {
  /** Names the source item, so it is unique in the list and settles the order of items from the same moment. */
  key: z.string(),
  /** When it happened, which orders the list. For a quick invite or attendance it can be the earliest possible time, so Home shows `startAt` there. */
  createdAt: z.iso.datetime(),
};

/** One row of Home's Recent Activity, with only what the row shows and the id its link needs. */
export const communityActivityItemSchema = z.discriminatedUnion("kind", [
  /** `excerpt` is plain text, and null for an announcement without text. */
  z.strictObject({ ...activityShape, kind: z.literal("announcement"), messageId: z.uuid(), authorName: z.string(), excerpt: z.string().max(announcementExcerptLength).nullable() }),
  z.strictObject({ ...activityShape, kind: z.literal("member-joined"), memberId: z.uuid(), memberName: z.string() }),
  z.strictObject({ ...activityShape, kind: z.literal("celebration"), messageId: z.uuid(), memberName: z.string(), milestone: celebrationMilestoneSchema, fieldName: z.string() }),
  z.strictObject({ ...activityShape, kind: z.literal("meetup"), meetupId: z.uuid(), title: z.string() }),
  z.strictObject({ ...activityShape, kind: z.literal("quick-invite"), inviteId: z.uuid(), title: z.string(), organizerName: z.string(), startAt: z.iso.datetime() }),
  z.strictObject({ ...activityShape, kind: z.literal("activity-idea"), ideaId: z.uuid(), title: z.string(), authorName: z.string() }),
  /** `otherCount` counts only other members whose names could show here, so it never hints at someone who hides theirs. */
  z.strictObject({ ...activityShape, kind: z.literal("attendance"), meetupId: z.uuid(), title: z.string(), memberName: z.string(), otherCount: z.number().int().nonnegative(), startAt: z.iso.datetime() }),
]);

/** Home for one community: one entry of data for each enabled area that contributes, which the web reads with that area's own schema, and what happened lately across the areas. */
export const communityHomeSchema = z.strictObject({
  areas: z.array(z.strictObject({ id: z.string(), data: z.unknown() })),
  recentActivity: z.array(communityActivityItemSchema).max(communityActivityLimit),
  reminders: z.array(memberReminderSchema).optional(),
});

export type CommunityActivityItem = z.infer<typeof communityActivityItemSchema>;
export type CommunityHome = z.infer<typeof communityHomeSchema>;
export type CommunitiesOverview = z.infer<typeof communitiesOverviewSchema>;
/** What one area contributes to a community's row in the overview, beside the unread count it gives on its own. */
export type OverviewContribution = Partial<Pick<CommunitiesOverview[number], "needsReply" | "nextStartAt">>;
export type CommunitiesDashboard = z.infer<typeof communitiesDashboardSchema>;
export type DashboardMeetup = z.infer<typeof dashboardMeetupSchema>;
export type DashboardUnreadCommunities = CommunitiesDashboard["unreadAnnouncements"];
/** What one area contributes to the dashboard; core merges the contributions over empty sections. */
export type DashboardContribution = Partial<Omit<CommunitiesDashboard, "hasCommunities">>;
