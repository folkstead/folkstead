import { Link } from "@tanstack/react-router";
import { Button, InlineError, SkeletonRows } from "@folkstead/ui/controls";
import { PanelHeading } from "@folkstead/ui/icons";
import type { HomeCardProps } from "#platform/web";
import type { MeetupPriorities } from "./home-cards";
import { formatMeetupStart } from "./meetup-time";
import { quickInviteLocation, useInviteTime } from "./quick-invite-resource";

export function QuickInvitesHomeCard({ community, load, onRetry }: HomeCardProps<MeetupPriorities>) {
  const params = { slug: community.slug };
  const invites = load.status === "ready" ? load.data.quickInvites ?? [] : [];
  const now = useInviteTime(invites);
  const active = invites.filter(({ startAt }) => Date.parse(startAt) > now);
  return <section className="panel stack-tight" aria-labelledby="home-quick-invites">
    <PanelHeading icon="clock"><h2 id="home-quick-invites">Quick Invites</h2></PanelHeading>
    {load.status === "loading" && <SkeletonRows label="Loading quick invites" count={1} />}
    {load.status === "error" && <div className="row">
      <InlineError>We couldn’t load quick invites.</InlineError>
      <Button variant="secondary" pending={load.retrying} onClick={onRetry}>Try again</Button>
    </div>}
    {active.length > 0 && <ul className="item-rows">{active.map((invite) => <li key={invite.id}>
      <Link to="/c/$slug/meetups/quick-invites/$inviteId" params={{ ...params, inviteId: invite.id }}>
        <span className="item-title">{invite.title}</span>
        <span className="meta"><time dateTime={invite.startAt}>{formatMeetupStart(invite.startAt)}</time> · {quickInviteLocation(invite)}</span>
      </Link>
    </li>)}</ul>}
    <div><Button asChild><Link to="/c/$slug/meetups/quick-invites/new" params={params}>Anyone free?</Link></Button></div>
  </section>;
}
