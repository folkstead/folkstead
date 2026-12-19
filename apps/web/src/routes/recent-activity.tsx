import { Link } from "@tanstack/react-router";
import { useEffect } from "react";
import type { ReactNode } from "react";
import { celebrationMilestoneLabel } from "@folkstead/contracts/chat";
import type { Community } from "@folkstead/contracts/community";
import { hasFeature } from "@folkstead/contracts/features";
import { Button, EmptyState, SkeletonRows } from "@folkstead/ui/controls";
import { PanelHeading } from "@folkstead/ui/icons";
import type { CommunityActivityItem } from "#communities/contracts";
import { formatMeetupStart } from "#meetups/web/shell";
import { formatPostedAt, rememberCount, skeletonCount } from "#platform/web";
import type { HomeLoad } from "#platform/web";

const listName = "recent-activity";

/** The lines inside a row's link: what happened, a line about it, and its type with the time that matters for it. */
function Lines({ title, detail, label, time, children }: { title: string; detail?: string | null; label: string; time: string; children: ReactNode }) {
  return <>
    <span className="item-title">{title}</span>
    {detail && <span className="hint">{detail}</span>}
    <span className="meta">{label} · <time dateTime={time}>{children}</time></span>
  </>;
}

function Posted({ item, ...lines }: { item: CommunityActivityItem; title: string; detail?: string | null; label: string }) {
  return <Lines {...lines} time={item.createdAt}>{formatPostedAt(item.createdAt)}</Lines>;
}

function attendanceLine({ memberName, otherCount, startAt }: Extract<CommunityActivityItem, { kind: "attendance" }>) {
  const who = memberName + (otherCount === 0 ? "" : ` and ${otherCount} ${otherCount === 1 ? "other" : "others"}`);
  if (Date.parse(startAt) <= Date.now()) return who + " said yes";
  return who + (otherCount === 0 ? " is going" : " are going");
}

function ActivityLink({ item, slug }: { item: CommunityActivityItem; slug: string }) {
  switch (item.kind) {
    case "announcement":
      return <Link to="/c/$slug/chat/announcements" params={{ slug }} search={{ message: item.messageId }}>
        <Posted item={item} title={item.authorName + " posted an announcement"} detail={item.excerpt} label="Announcement" />
      </Link>;
    case "member-joined":
      return <Link to="/c/$slug/members/$membershipId" params={{ slug, membershipId: item.memberId }}>
        <Posted item={item} title={item.memberName + " joined"} label="New member" />
      </Link>;
    case "celebration":
      return <Link to="/c/$slug/chat" params={{ slug }} search={{ message: item.messageId }}>
        <Posted item={item} title={"Congratulations, " + item.memberName + "!"} label="Celebration"
          detail={celebrationMilestoneLabel(item.milestone) + " since their " + item.fieldName} />
      </Link>;
    case "meetup":
      return <Link to="/c/$slug/meetups/$meetupId" params={{ slug, meetupId: item.meetupId }}>
        <Posted item={item} title={item.title} label="New meetup" />
      </Link>;
    case "quick-invite":
      return <Link to="/c/$slug/meetups/quick-invites/$inviteId" params={{ slug, inviteId: item.inviteId }}>
        <Lines title={item.title} detail={item.organizerName + " asked who’s free"} label="Quick invite" time={item.startAt}>{formatMeetupStart(item.startAt)}</Lines>
      </Link>;
    case "activity-idea":
      return <Link to="/c/$slug/meetups/ideas/$ideaId" params={{ slug, ideaId: item.ideaId }}>
        <Posted item={item} title={item.title} detail={"Suggested by " + item.authorName} label="Activity idea" />
      </Link>;
    case "attendance":
      return <Link to="/c/$slug/meetups/$meetupId" params={{ slug, meetupId: item.meetupId }}>
        <Lines title={item.title} detail={attendanceLine(item)} label="Replies" time={item.startAt}>{formatMeetupStart(item.startAt)}</Lines>
      </Link>;
  }
}

/** Home's Recent Activity: what happened lately across the community, newest first. It follows the member's own priorities. */
export function RecentActivity({ community, load }: { community: Community; load: HomeLoad<readonly CommunityActivityItem[]> }) {
  const { id, slug } = community;
  const params = { slug };
  const count = load.status === "ready" ? load.data.length : undefined;
  useEffect(() => {
    if (count !== undefined) rememberCount(listName, id, count);
  }, [count, id]);
  const meetups = hasFeature(community, "meetups");
  const chat = hasFeature(community, "chat");
  // Only Meetups and Chat have activity to show.
  if (!meetups && !chat) return null;
  return (
    <section className="panel stack-tight" aria-labelledby="community-home-activity">
      <PanelHeading icon="clock"><h2 id="community-home-activity">Recent Activity</h2></PanelHeading>
      {load.status === "loading" && <SkeletonRows label="Loading recent activity" count={skeletonCount(listName, id)} />}
      {load.status === "error" && <p className="hint">Unavailable.</p>}
      {load.status === "ready" && (load.data.length > 0
        ? <ul className="item-rows">{load.data.map((item) => <li key={item.key}><ActivityLink item={item} slug={slug} /></li>)}</ul>
        : <EmptyState title="No recent activity" headingLevel={3} action={<div className="row community-home-activity-links">
          {meetups && <Button asChild variant="quiet"><Link to="/c/$slug/meetups" params={params}>Go to Meetups</Link></Button>}
          {chat && <Button asChild variant="quiet"><Link to="/c/$slug/chat" params={params}>Go to Chat</Link></Button>}
          {hasFeature(community, "announcements") && <Button asChild variant="quiet"><Link to="/c/$slug/chat/announcements" params={params}>Go to Announcements</Link></Button>}
        </div>}>It’s been quiet for the last 30 days. See what’s there, or start something new.</EmptyState>)}
    </section>
  );
}
