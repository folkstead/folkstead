// Communities contracts: the Communities Dashboard and the unread totals the community switcher shows.
import { z } from "zod";
import { communityLogoVersionSchema, communityThemeSchema } from "#contracts/community";
import { meetupSummarySchema } from "#contracts/meetup";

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

export const communitiesDashboardSchema = z.strictObject({
  hasCommunities: z.boolean(),
  upcoming: z.array(dashboardMeetupSchema).max(dashboardMeetupLimit),
  needsReply: z.array(dashboardMeetupSchema).max(dashboardMeetupLimit),
});

export const dashboardUnreadCommunitiesSchema = z.array(z.strictObject(dashboardCommunityShape));

export const communityUnreadTotalsSchema = z.array(z.strictObject({
  communitySlug: z.string(),
  unread: z.number().int().positive(),
}));

export type CommunityUnreadTotals = z.infer<typeof communityUnreadTotalsSchema>;
export type CommunitiesDashboard = z.infer<typeof communitiesDashboardSchema>;
export type DashboardMeetup = z.infer<typeof dashboardMeetupSchema>;
export type DashboardUnreadCommunities = z.infer<typeof dashboardUnreadCommunitiesSchema>;
