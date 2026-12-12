import { z } from "zod";
import { meetupSummarySchema } from "./meetup.js";

export const dashboardMeetupLimit = 5;

const dashboardMeetupSchema = meetupSummarySchema.pick({ id: true, title: true, startAt: true }).extend({
  communityName: z.string(),
  communitySlug: z.string(),
}).strict();

export const communitiesDashboardSchema = z.strictObject({
  hasCommunities: z.boolean(),
  upcoming: z.array(dashboardMeetupSchema).max(dashboardMeetupLimit),
  needsReply: z.array(dashboardMeetupSchema).max(dashboardMeetupLimit),
});

export const dashboardUnreadCommunitiesSchema = z.array(z.strictObject({
  communityName: z.string(),
  communitySlug: z.string(),
}));

export const communityUnreadTotalsSchema = z.array(z.strictObject({
  communitySlug: z.string(),
  unread: z.number().int().positive(),
}));

export type CommunityUnreadTotals = z.infer<typeof communityUnreadTotalsSchema>;
export type CommunitiesDashboard = z.infer<typeof communitiesDashboardSchema>;
export type DashboardMeetup = z.infer<typeof dashboardMeetupSchema>;
export type DashboardUnreadCommunities = z.infer<typeof dashboardUnreadCommunitiesSchema>;
