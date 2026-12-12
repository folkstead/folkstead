import { Link } from "@tanstack/react-router";
import { chatReportDetailSchema, chatReportListSchema } from "../../../../../libs/contracts/src/chat-report";
import type { ChatReportDetail, ChatReportList } from "../../../../../libs/contracts/src/chat-report";
import type { Community } from "../../../../../libs/contracts/src/community";
import { BackLink, PageHeader } from "../../../../../libs/ui/src/controls";
import { api, communityPath } from "../../api";
import { ReportDetailView, ReportList, directOwnerOutcomes, ownerOutcomes } from "../chat/report-review";

const reportsPath = (community: Community) => communityPath(community.id) + "/chat/reports";

/** Owner review of the reports about other members' messages; the Admin section hides it from everyone else. */
export function CommunityReportsPage({ community, initial }: { community: Community; initial: ChatReportList }) {
  const base = reportsPath(community);
  return <>
    <PageHeader eyebrow={community.name} title="Reports">Review reports about messages in {community.name}.</PageHeader>
    <ReportList initial={initial}
      loadMore={(cursor) => api(base + "?cursor=" + encodeURIComponent(cursor), chatReportListSchema)}
      link={(report, content) => <Link to="/c/$slug/admin/reports/$reportId" params={{ slug: community.slug, reportId: report.id }}>{content}</Link>} />
  </>;
}

function MessageLink({ community, report }: { community: Community; report: ChatReportDetail }) {
  const { liveMessage } = report;
  // A direct-message report has no live message: reviewers never get a link to the conversation.
  if (!liveMessage) return null;
  if (liveMessage.state === "removed") return <p className="hint">The message was removed.</p>;
  if (liveMessage.state === "unavailable") return <p className="hint">The message is no longer available.</p>;
  return <p>{liveMessage.feed === "announcements"
    ? <Link to="/c/$slug/chat/announcements" params={{ slug: community.slug }} search={{ message: liveMessage.messageId }}>View message in Chat</Link>
    : <Link to="/c/$slug/chat" params={{ slug: community.slug }} search={{ message: liveMessage.messageId }}>View message in Chat</Link>}</p>;
}

export function CommunityReportPage({ community, initial }: { community: Community; initial: ChatReportDetail }) {
  return <>
    <BackLink><Link to="/c/$slug/admin/reports" params={{ slug: community.slug }}>Back to Reports</Link></BackLink>
    <PageHeader eyebrow={community.name} title="Report Details" />
    <ReportDetailView key={initial.id} initial={initial} path={reportsPath(community) + "/" + encodeURIComponent(initial.id)}
      schema={chatReportDetailSchema} outcomes={(report) => report.feed === "direct" ? directOwnerOutcomes : ownerOutcomes}
      messageLink={(report) => <MessageLink community={community} report={report} />}
      guidance={<p className="hint">{initial.feed === "direct" ? "To act, go to " : "To act, open the message in Chat or go to "}<Link to="/c/$slug/admin/members-and-invitations" params={{ slug: community.slug }}>Members &amp; Invitations</Link>, then come back to record what you decided.</p>} />
  </>;
}
