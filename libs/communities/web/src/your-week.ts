import type { CommunitiesDashboard, DashboardMeetup, DashboardUnreadCommunities } from "#communities/contracts";

/** One Meetup of Your Week, and whether it waits for the member's answer. */
export interface WeekMeetup { meetup: DashboardMeetup; needsReply: boolean }

/** "1 reply needed", the same words wherever a community or a total has any. */
export const repliesNeeded = (count: number) => `${count} ${count === 1 ? "reply" : "replies"} needed`;

export const byStart = (a: DashboardMeetup, b: DashboardMeetup) => Date.parse(a.startAt) - Date.parse(b.startAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** The server's totals. A server without them sends its whole list, as far as the page can tell. */
export function weekTotals({ upcoming, upcomingTotal = upcoming.length, needsReply, needsReplyTotal = needsReply.length }: CommunitiesDashboard) {
  return { upcoming: upcomingTotal, needsReply: needsReplyTotal };
}

/**
 * Upcoming Meetups and those waiting for a reply as one list, in the server's order: by start, then id. Where a list was cut
 * short, what follows its last Meetup is unknown, so the agenda ends at the earliest such point and `cut` says so. Past it a day
 * could look emptier than it is.
 */
export function mergeWeek(data: CommunitiesDashboard): { meetups: WeekMeetup[]; cut: boolean } {
  const totals = weekTotals(data);
  const waiting = new Set(data.needsReply.map(({ id }) => id));
  const meetups = [
    ...data.needsReply.map((meetup) => ({ meetup, needsReply: true })),
    ...data.upcoming.filter(({ id }) => !waiting.has(id)).map((meetup) => ({ meetup, needsReply: false })),
  ].sort((a, b) => byStart(a.meetup, b.meetup));
  const ends = [
    ...(totals.upcoming > data.upcoming.length ? data.upcoming.slice(-1) : []),
    ...(totals.needsReply > data.needsReply.length ? data.needsReply.slice(-1) : []),
  ].sort(byStart);
  const end = ends[0];
  return end ? { meetups: meetups.filter(({ meetup }) => byStart(meetup, end) <= 0), cut: true } : { meetups, cut: false };
}

/** One community with something unread, and which of its feeds. */
export interface UnreadCommunity { community: DashboardUnreadCommunities[number]; announcements: boolean; chat: boolean }

/** The two unread lists as one row per community, by name. */
export function mergeUnread({ unreadAnnouncements, unreadCommunityChat }: CommunitiesDashboard): UnreadCommunity[] {
  const rows = new Map<string, UnreadCommunity>();
  for (const community of unreadAnnouncements) rows.set(community.communityId, { community, announcements: true, chat: false });
  for (const community of unreadCommunityChat) rows.set(community.communityId, { community, announcements: rows.has(community.communityId), chat: true });
  return [...rows.values()].sort((a, b) => a.community.communityName.localeCompare(b.community.communityName) || a.community.communitySlug.localeCompare(b.community.communitySlug));
}
