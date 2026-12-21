import { Link } from "@tanstack/react-router";
import { Fragment } from "react";
import { SummaryPhrases } from "@folkstead/ui/summary-phrases";
import type { CommunitiesDashboard } from "#communities/contracts";
import { ReplyChip } from "#platform/web";
import type { AgendaRow, ReplyState } from "#platform/web";
import { mergeUnread, weekTotals } from "./your-week";
import type { WeekMeetup } from "./your-week";

// What the Communities Dashboard and the Your Week preview on Your Communities share.

/** What waits across the member's communities. `upcoming` is left out when it is not known. */
export interface WeekCounts { needsReply: number; upcoming?: number; unread: number }

export function weekCounts(data: CommunitiesDashboard): WeekCounts {
  return { ...weekTotals(data), unread: mergeUnread(data).length };
}

/** A number and its noun, which stand out and stay together when they fit. */
function Count({ value, one, many }: { value: number; one: string; many: string }) {
  return <b>{value}{"\u00a0"}{value === 1 ? one : many}</b>;
}

/** What waits across the communities, in one sentence. A part with nothing to say is left out. */
export function WeekSummary({ counts: { needsReply, upcoming = 0, unread } }: { counts: WeekCounts }) {
  const parts = [
    needsReply > 0 && <Fragment key="replies"><Count value={needsReply} one="proposal" many="proposals" /> {needsReply === 1 ? "needs" : "need"} your reply</Fragment>,
    upcoming > 0 && <Fragment key="meetups"><Count value={upcoming} one="meetup" many="meetups" /> coming up</Fragment>,
    unread > 0 && <Fragment key="unread">{needsReply + upcoming > 0 ? "unread" : "Unread"} in <Count value={unread} one="community" many="communities" /></Fragment>,
  ].filter((part) => part !== false);
  if (parts.length === 0) return <>You’re all caught up.</>;
  return <SummaryPhrases parts={parts} />;
}

/** One Meetup of Your Week as an agenda row, with its community and the member's reply. */
export function agendaRow({ meetup, needsReply }: WeekMeetup): AgendaRow {
  const reply: ReplyState | undefined = needsReply ? "needed" : meetup.viewerIsOrganizer && !meetup.reply?.canRsvp ? "organizing" : meetup.ownAnswer ?? undefined;
  return {
    id: meetup.id,
    startAt: meetup.startAt,
    title: meetup.title,
    link: <Link to="/c/$slug/meetups/$meetupId" params={{ slug: meetup.communitySlug, meetupId: meetup.id }} />,
    community: {
      id: meetup.communityId, name: meetup.communityName, theme: meetup.communityTheme, hasLogo: meetup.communityHasLogo,
      ...(meetup.communityLogoVersion && { logoVersion: meetup.communityLogoVersion }),
    },
    ...(reply && { chip: <ReplyChip state={reply} /> }),
  };
}
