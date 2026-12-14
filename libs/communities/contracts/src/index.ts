// Communities contracts: the Communities Dashboard, the unread totals the community switcher shows, and a community's Home.
import { z } from "zod";
import { communityLogoVersionSchema, communityThemeSchema } from "#contracts/community";
import { meetupSummarySchema } from "#contracts/meetup";
import { memberReminderSchema } from "#contracts/member-reminders";

export const dashboardMeetupLimit = 5;

/** What a dashboard row shows of its community: the name to read, the slug to link, and the mark (palette plus logo, as in a community). */
const dashboardCommunityShape = {
  communityId: z.uuid(),
  communityName: z.string(),
  communitySlug: z.string(),
  communityTheme: communityThemeSchema,
  communityHasLogo: z.boolean(),
  communityLogoVersion: communityLogoVersionSchema.optional(),
};

const dashboardMeetupSchema = meetupSummarySchema.pick({ id: true, title: true, startAt: true }).extend(dashboardCommunityShape).strict();

const dashboardCommunitySchema = z.strictObject(dashboardCommunityShape);

/** The whole Communities Dashboard in one response: Meetups, then the communities with unread Announcements and unread Community Chat. */
export const communitiesDashboardSchema = z.strictObject({
  hasCommunities: z.boolean(),
  upcoming: z.array(dashboardMeetupSchema).max(dashboardMeetupLimit),
  needsReply: z.array(dashboardMeetupSchema).max(dashboardMeetupLimit),
  unreadAnnouncements: z.array(dashboardCommunitySchema),
  unreadCommunityChat: z.array(dashboardCommunitySchema),
});

export const communityUnreadTotalsSchema = z.array(z.strictObject({
  communitySlug: z.string(),
  unread: z.number().int().positive(),
}));

/** Home for one community: one entry of data for each enabled area that contributes. The web reads each entry with that area's own schema. */
export const communityHomeSchema = z.strictObject({
  areas: z.array(z.strictObject({ id: z.string(), data: z.unknown() })),
  reminders: z.array(memberReminderSchema).optional(),
});

export type CommunityHome = z.infer<typeof communityHomeSchema>;
export type CommunityUnreadTotals = z.infer<typeof communityUnreadTotalsSchema>;
export type CommunitiesDashboard = z.infer<typeof communitiesDashboardSchema>;
export type DashboardMeetup = z.infer<typeof dashboardMeetupSchema>;
export type DashboardUnreadCommunities = CommunitiesDashboard["unreadAnnouncements"];
/** What one area contributes to the dashboard; core merges the contributions over empty sections. */
export type DashboardContribution = Partial<Omit<CommunitiesDashboard, "hasCommunities">>;
