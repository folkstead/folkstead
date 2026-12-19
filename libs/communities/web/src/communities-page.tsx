import { Link } from "@tanstack/react-router";
import { useId } from "react";
import type { Community } from "@folkstead/contracts/community";
import { Button, ChevronIcon, Chip, EmptyState, PageHeader } from "@folkstead/ui/controls";
import { CommunityMark, communityLogo } from "#platform/web";

export function CommunitiesPage({ communities, setupOpen = false }: { communities: Community[]; setupOpen?: boolean }) {
  const id = useId();
  const create = <Button asChild><Link to="/communities/new">Create a community</Link></Button>;
  const setup = <li>
    <Link to="/account/setup" aria-labelledby={id + "-setup-title"} aria-describedby={id + "-setup-description"}>
      <span className="item-title" id={id + "-setup-title"}>Finish Account Setup</span>
      <span className="hint" id={id + "-setup-description"}>Usual times, notifications, and account recovery.</span>
      <ChevronIcon />
    </Link>
  </li>;
  return (
    <>
      <PageHeader title="Your Communities" actions={communities.length ? [{
        label: "Create a community", icon: "plus", variant: "primary", link: <Link to="/communities/new" />,
      }] : undefined}>Choose where you’d like to spend time today.</PageHeader>
      {communities.length ? (
        <div className="stack">
          <div className="panel settings-list">
            <ul className="item-rows">
              {setupOpen && setup}
              <li>
                <Link to="/communities/dashboard" aria-labelledby={id + "-title"} aria-describedby={id + "-description"}>
                  <span className="item-title" id={id + "-title"}>Communities Dashboard</span>
                  <span className="hint" id={id + "-description"}>Upcoming meetups and unread messages across your communities.</span>
                  <ChevronIcon />
                </Link>
              </li>
            </ul>
          </div>
          <ul className="community-list">
            {communities.map((community) => (
              <li className="panel linked-card community-card" data-theme={community.theme} key={community.id}>
                <CommunityMark name={community.name} logo={communityLogo(community)} />
                <div className="stack-tight">
                  <h2><Link to="/c/$slug/home" params={{ slug: community.slug }}>{community.name}</Link></h2>
                  <p className="reading-text clamp-2">{community.purpose}</p>
                  <p className="community-card-foot">
                    {community.membership.role !== "member" && <Chip tone="accent">{community.membership.role === "owner" ? "Owner" : "Admin"}</Chip>}
                    <span className="meta">Your name here is {community.membership.displayName}.</span>
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="stack">
          {setupOpen && <div className="panel settings-list"><ul className="item-rows">{setup}</ul></div>}
          <EmptyState title="No communities yet" action={create}>Create a community, or open an invitation link from someone you know.</EmptyState>
        </div>
      )}
    </>
  );
}
