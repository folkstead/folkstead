import { Link, Outlet } from "@tanstack/react-router";
import type { ReactNode } from "react";
import type { Community } from "../../../../libs/contracts/src/community";
import { Button } from "../../../../libs/ui/src/controls";
import { communityPath } from "../api";

export function Intro({ label, title, children }: { label?: string; title: string; children?: ReactNode }) {
  return (
    <section className="intro">
      {label && <p className="eyebrow">{label}</p>}
      <h1 tabIndex={-1}>{title}</h1>
      {children && <p className="reading-text">{children}</p>}
    </section>
  );
}

export function CommunityMark({ name, logo }: { name: string; logo?: string | undefined }) {
  return logo
    ? <img className="mark" src={logo} alt="" />
    : <span className="mark" aria-hidden="true">{Array.from(name.trim())[0] ?? "F"}</span>;
}

export function CommunityPreview({ name, purpose, theme, logo }: {
  name: string;
  purpose: string;
  theme?: Community["theme"] | undefined;
  logo?: string | undefined;
}) {
  return (
    <aside className="preview" data-theme={theme}>
      <CommunityMark name={name} logo={logo} />
      <span className="chip">Invite-only membership</span>
      <h2 className="preview-title">{name || "Your community"}</h2>
      <p className="reading-text">{purpose || "Your community purpose will appear here."}</p>
    </aside>
  );
}

export function communityLogo(community: Community) {
  return community.hasLogo ? communityPath(community.id) + "/logo" : undefined;
}

export function CommunitiesPage({ communities }: { communities: Community[] }) {
  return (
    <>
      <div className="row spread">
        <Intro title="Your communities">Choose where you’d like to spend time today.</Intro>
        <Button asChild><Link to="/communities/new">Create a community</Link></Button>
      </div>
      {communities.length ? (
        <ul className="community-list">
          {communities.map((community) => (
            <li className="panel community-card" data-theme={community.theme} key={community.id}>
              <CommunityMark name={community.name} logo={communityLogo(community)} />
              <div className="stack-tight">
                <h2><Link to="/c/$slug/welcome" params={{ slug: community.slug }}>{community.name}</Link></h2>
                <p className="reading-text">{community.purpose}</p>
                <p className="hint">Your name here is {community.membership.displayName}.</p>
              </div>
            </li>
          ))}
        </ul>
      ) : <section className="empty"><h2>No communities yet</h2><p className="hint">Create a community or follow an invitation from someone you know.</p></section>}
    </>
  );
}

export function CommunityFrame({ community }: { community: Community }) {
  const params = { slug: community.slug };
  return (
    <div className="community-view" data-theme={community.theme}>
      <nav className="community-nav" aria-label="Community">
        <Link to="/c/$slug/welcome" params={params} activeOptions={{ exact: true }}>Welcome</Link>
        <Link to="/c/$slug/meetups" params={params}>Meetups</Link>
        <Link to="/c/$slug/conversations" params={params}>Conversations</Link>
        <Link to="/c/$slug/members" params={params}>Members</Link>
        <Link to="/c/$slug/profile" params={params}>Profile</Link>
        {community.membership.role === "owner" && <>
          <Link to="/c/$slug/invitations" params={params}>Invitations</Link>
          <Link to="/c/$slug/admin" params={params}>Admin</Link>
        </>}
      </nav>
      <Outlet key={community.id} />
    </div>
  );
}

export function CommunityAdminPage({ community }: { community: Community }) {
  return <>
    <Intro title="Admin">Manage settings for {community.name}.</Intro>
    <section className="panel">
      <h2><Link to="/c/$slug/admin/profile-fields" params={{ slug: community.slug }}>Profile fields</Link></h2>
      <p className="hint">Choose which dates members can add to their profiles and how they’re organized.</p>
    </section>
  </>;
}
