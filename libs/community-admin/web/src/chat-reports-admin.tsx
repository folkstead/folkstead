import { useContext, useState } from "react";
import { Link } from "@tanstack/react-router";
import { chatReportDetailSchema, chatReportListSchema } from "@folkstead/contracts/chat-reports";
import type { ChatReportDetail, ChatReportList } from "@folkstead/contracts/chat-reports";
import type { Community } from "@folkstead/contracts/community";
import { hasFeature } from "@folkstead/contracts/features";
import { meetupPhotosPath } from "@folkstead/contracts/meetup-photo";
import { Button, Field, InlineError, Notice, PageHeader } from "@folkstead/ui/controls";
import { api, apiAction, communityPath, NoticeContext } from "#platform/web";
import { ReportDetailView, ReportList, directOwnerOutcomes, ownerOutcomes } from "./report-review";
import { AdminSection } from "./community-admin";

const reportsPath = (community: Community) => communityPath(community.id) + "/chat/reports";

/** Community moderation of reports about other members' messages; the Admin section hides it from everyone else. */
export function CommunityReportsPage({ community, initial }: { community: Community; initial: ChatReportList }) {
  const base = reportsPath(community);
  return <>
    <PageHeader plain eyebrow={community.name} title="Reports">Review reports about messages and photos in {community.name}.</PageHeader>
    <ReportList initial={initial}
      loadMore={(cursor) => api(base + "?cursor=" + encodeURIComponent(cursor), chatReportListSchema)}
      link={(report, content) => <Link to="/c/$slug/admin/reports/$reportId" params={{ slug: community.slug, reportId: report.id }}>{content}</Link>} />
  </>;
}

/** Open reports stay reviewable while Chat, or Announcements for a report about one of its messages, is off; then there is nowhere to open the message. */
function inChat(community: Community, report: ChatReportDetail) {
  return report.feed !== "meetup-photo" && hasFeature(community, "chat") && (report.feed !== "announcements" || hasFeature(community, "announcements"));
}

function MessageLink({ community, report }: { community: Community; report: ChatReportDetail }) {
  const { liveMessage } = report;
  // A direct-message report has no live message: reviewers never get a link to the conversation.
  if (report.moderationPhoto) return <RemoveReportedPhoto community={community} photo={report.moderationPhoto} />;
  if (!liveMessage) return null;
  if (!inChat(community, report)) return null;
  if (liveMessage.state === "removed") return <p className="hint">The message was removed.</p>;
  if (liveMessage.state === "unavailable") return <p className="hint">The message is no longer available.</p>;
  return <p>{liveMessage.feed === "announcements"
    ? <Link to="/c/$slug/chat/announcements" params={{ slug: community.slug }} search={{ message: liveMessage.messageId }}>View message in Chat</Link>
    : <Link to="/c/$slug/chat" params={{ slug: community.slug }} search={{ message: liveMessage.messageId }}>View message in Chat</Link>}</p>;
}

function RemoveReportedPhoto({ community, photo }: { community: Community; photo: NonNullable<ChatReportDetail["moderationPhoto"]> }) {
  const [confirming, setConfirming] = useState(false);
  const [removed, setRemoved] = useState(false);
  const [pending, setPending] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const notice = useContext(NoticeContext);
  async function remove() {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      await apiAction(meetupPhotosPath(community.id, photo.meetupId) + "/" + photo.id, {
        method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reason }),
      });
      setRemoved(true);
      notice("Photo removed.");
    } catch {
      setError("We couldn’t remove this photo. Refresh the report and try again.");
    } finally {
      setPending(false);
    }
  }
  if (removed) return <p className="hint">The photo was removed.</p>;
  if (!confirming) return <div><Button type="button" variant="secondary" onClick={() => setConfirming(true)}>Remove live photo</Button></div>;
  return <Notice tone="danger">
    <p>Remove the photo from the meetup and its Chat cards? The report keeps its evidence until it expires.</p>
    <Field label="Removal reason (optional)" controlProps={{ value: reason, maxLength: 500, onChange: (event) => setReason(event.target.value) }} />
    <div className="row">
      <Button type="button" variant="danger" pending={pending} onClick={() => void remove()}>Remove photo</Button>
      <Button type="button" variant="quiet" disabled={pending} onClick={() => setConfirming(false)}>Keep photo</Button>
    </div>
    <InlineError>{error}</InlineError>
  </Notice>;
}

export function CommunityReportPage({ community, initial }: { community: Community; initial: ChatReportDetail }) {
  return <AdminSection slug={community.slug} parent={{ label: "Reports", link: <Link to="/c/$slug/admin/reports" params={{ slug: community.slug }} /> }}>
    <PageHeader plain eyebrow={community.name} title="Report Details" />
    <ReportDetailView key={initial.id} initial={initial} path={reportsPath(community) + "/" + encodeURIComponent(initial.id)}
      schema={chatReportDetailSchema} outcomes={(report) => report.feed === "direct" ? directOwnerOutcomes : ownerOutcomes}
      messageLink={(report) => <MessageLink community={community} report={report} />}
      guidance={<p>{initial.feed === "direct" || !inChat(community, initial) ? "To act, go to " : "To act, open the message in Chat or go to "}<Link to="/c/$slug/admin/members-and-invitations" params={{ slug: community.slug }}>Members &amp; Invitations</Link>, then come back to record what you decided.</p>} />
  </AdminSection>;
}
