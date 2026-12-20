import type { MouseEvent } from "react";
import type { ChatFeed } from "@folkstead/contracts/chat";
import type { Community } from "@folkstead/contracts/community";
import { hasFeature } from "@folkstead/contracts/features";
import { chatReportFeedLabels, chatReportMineSchema } from "#chat/contracts";
import type { ChatReportMine } from "#chat/contracts";
import { Chip, EmptyState, PageHeader } from "@folkstead/ui/controls";
import { api, communityPath, formatDay, routeResourceError } from "#platform/web";

function chatContextUrl(slug: string, feed: ChatFeed, messageId: string) {
  return `/c/${encodeURIComponent(slug)}/chat${feed === "announcements" ? "/announcements" : ""}?message=${encodeURIComponent(messageId)}`;
}

export function MyReportsPage({ community, initial, navigate }: {
  community: Community; initial: ChatReportMine; navigate: (url: string) => void;
}) {
  const link = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(event.currentTarget.pathname + event.currentTarget.search);
  };
  const chat = `/c/${encodeURIComponent(community.slug)}/chat`;
  return <>
    <PageHeader eyebrow={community.name} title="My Reports" back={{ label: "Chat", link: <a href={chat} onClick={link} /> }}>Reports you sent about other members’ messages. They are kept for 30 days.</PageHeader>
    {initial.items.length === 0
      ? <EmptyState title="No reports">When you report a message, you can follow it here.</EmptyState>
      : <ul className="panel item-rows report-rows" aria-label="Your reports">
        {initial.items.map((report) => <li key={report.id}>
          <div className="report-row">
            <div className="stack-tight">
              <strong>{chatReportFeedLabels[report.feed]}</strong>
              <span className="hint">Sent {formatDay(report.submittedAt)} · Expires {formatDay(report.expiresAt)}</span>
              {report.feed !== "direct" && report.feed !== "meetup-photo" && (report.feed !== "announcements" || hasFeature(community, "announcements")) && <a href={chatContextUrl(community.slug, report.feed, report.messageId)} onClick={link}>View message in Chat</a>}
            </div>
            <Chip tone={report.status === "resolved" ? "success" : undefined}>{report.status === "resolved" ? "Resolved" : "Open"}</Chip>
          </div>
        </li>)}
      </ul>}
  </>;
}

/** The reports the member has made. */
export function loadMyReports(communityId: string, signal: AbortSignal) {
  return api(communityPath(communityId) + "/chat/reports/mine", chatReportMineSchema, { signal, cache: "no-store" }).catch(routeResourceError);
}
