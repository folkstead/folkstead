import { Link } from "@tanstack/react-router";
import { chatReportDetailSchema, chatReportListSchema } from "@folkstead/contracts/chat-reports";
import type { ChatReportDetail, ChatReportList } from "@folkstead/contracts/chat-reports";
import type { Community } from "@folkstead/contracts/community";
import { hasFeature } from "@folkstead/contracts/features";
import { PageHeader } from "@folkstead/ui/controls";
import { api, communityPath } from "#platform/web";
import { ReportDetailView, ReportList, directOwnerOutcomes, ownerOutcomes } from "./report-review";
import { AdminSection } from "./community-admin";

const reportsPath = (community: Community) => communityPath(community.id) + "/chat/reports";

/** Community moderation of reports about other members' messages; the Admin section hides it from everyone else. */
export function CommunityReportsPage({ community, initial }: { community: Community; initial: ChatReportList }) {
  const base = reportsPath(community);
  return <>
    <PageHeader eyebrow={community.name} title="Reports">Review reports about messages in {community.name}.</PageHeader>
    <ReportList initial={initial}
      loadMore={(cursor) => api(base + "?cursor=" + encodeURIComponent(cursor), chatReportListSchema)}
      link={(report, content) => <Link to="/c/$slug/admin/reports/$reportId" params={{ slug: community.slug, reportId: report.id }}>{content}</Link>} />
  </>;
}

/** Open reports stay reviewable while Chat, or Announcements for a report about one of its messages, is off; then there is nowhere to open the message. */
function inChat(community: Community, report: ChatReportDetail) {
  return hasFeature(community, "chat") && (report.feed !== "announcements" || hasFeature(community, "announcements"));
}

function MessageLink({ community, report }: { community: Community; report: ChatReportDetail }) {
  const { liveMessage } = report;
  // A direct-message report has no live message: reviewers never get a link to the conversation.
  if (!liveMessage) return null;
  if (!inChat(community, report)) return null;
  if (liveMessage.state === "removed") return <p className="hint">The message was removed.</p>;
  if (liveMessage.state === "unavailable") return <p className="hint">The message is no longer available.</p>;
  return <p>{liveMessage.feed === "announcements"
    ? <Link to="/c/$slug/chat/announcements" params={{ slug: community.slug }} search={{ message: liveMessage.messageId }}>View message in Chat</Link>
    : <Link to="/c/$slug/chat" params={{ slug: community.slug }} search={{ message: liveMessage.messageId }}>View message in Chat</Link>}</p>;
}

export function CommunityReportPage({ community, initial }: { community: Community; initial: ChatReportDetail }) {
  return <AdminSection slug={community.slug} parent={{ label: "Reports", link: <Link to="/c/$slug/admin/reports" params={{ slug: community.slug }} /> }}>
    <PageHeader eyebrow={community.name} title="Report Details" />
    <ReportDetailView key={initial.id} initial={initial} path={reportsPath(community) + "/" + encodeURIComponent(initial.id)}
      schema={chatReportDetailSchema} outcomes={(report) => report.feed === "direct" ? directOwnerOutcomes : ownerOutcomes}
      messageLink={(report) => <MessageLink community={community} report={report} />}
      guidance={<p className="hint">{initial.feed === "direct" || !inChat(community, initial) ? "To act, go to " : "To act, open the message in Chat or go to "}<Link to="/c/$slug/admin/members-and-invitations" params={{ slug: community.slug }}>Members &amp; Invitations</Link>, then come back to record what you decided.</p>} />
  </AdminSection>;
}
