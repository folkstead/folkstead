import { Link, Outlet, useRouterState } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Community } from "../../../../libs/contracts/src/community";
import { Button } from "../../../../libs/ui/src/controls";
import { communityPath } from "../api";
import { enterChatCommunity } from "../features/chat/draft-store";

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
  if (!community.hasLogo) return undefined;
  const path = communityPath(community.id) + "/logo";
  return community.logoVersion ? path + "?v=" + encodeURIComponent(community.logoVersion) : path;
}

export function CommunitiesPage({ communities }: { communities: Community[] }) {
  return (
    <>
      <div className="row spread">
        <Intro title="Your Communities">Choose where you’d like to spend time today.</Intro>
        <div className="row">
          <Button asChild variant="secondary"><Link to="/communities/dashboard">Communities Dashboard</Link></Button>
          <Button asChild><Link to="/communities/new">Create a community</Link></Button>
        </div>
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
  enterChatCommunity(community.id);
  const params = { slug: community.slug };
  const { href, pathname } = useRouterState({ select: (state) => state.location });
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const section = pathname.split("/")[3] ?? "";
  const secondaryActive = ["members", "profile", "invitations", "admin", "conversations"].includes(section);

  useEffect(() => setMoreOpen(false), [community.id, href]);
  useEffect(() => {
    if (!moreOpen) return;
    function onPointerDown(event: PointerEvent) {
      if (event.target instanceof Node && !moreRef.current?.contains(event.target)) setMoreOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [moreOpen]);

  function closeMore() {
    moreButtonRef.current?.focus({ preventScroll: true });
    setMoreOpen(false);
  }

  return (
    <div className="community-view" data-theme={community.theme}>
      <nav className="community-nav" aria-label="Community">
        <Link to="/c/$slug/welcome" params={params} activeOptions={{ exact: true }}>Welcome</Link>
        <Link to="/c/$slug/meetups" params={params}>Meetups</Link>
        <Link to="/c/$slug/chat" params={params}>Chat</Link>
        <Link to="/c/$slug/conversations" params={params}>Conversations</Link>
        <Link to="/c/$slug/members" params={params}>Members</Link>
        <Link to="/c/$slug/profile" params={params}>Profile</Link>
        {community.membership.role === "owner" && <>
          <Link to="/c/$slug/invitations" params={params}>Invitations</Link>
          <Link to="/c/$slug/admin" params={params}>Admin</Link>
        </>}
      </nav>
      <nav className="community-mobile-nav" aria-label="Community mobile">
        <Link to="/c/$slug/welcome" params={params} activeOptions={{ exact: true }}>
          <NavIcon name="home" /> <span>Welcome</span>
        </Link>
        <Link to="/c/$slug/meetups" params={params}>
          <NavIcon name="calendar" /> <span>Meetups</span>
        </Link>
        <Link to="/c/$slug/chat" params={params}>
          <NavIcon name="chat" /> <span>Chat</span>
        </Link>
        <div
          className="community-mobile-more"
          ref={moreRef}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setMoreOpen(false);
          }}
          onKeyDown={(event) => {
            if (moreOpen && event.key === "Escape") closeMore();
          }}
        >
          <button type="button" ref={moreButtonRef} aria-expanded={moreOpen} aria-controls={moreOpen ? "community-more-menu" : undefined} data-status={secondaryActive ? "active" : undefined} onClick={() => setMoreOpen((open) => !open)}>
            <NavIcon name="more" /> <span>More</span>
          </button>
          {moreOpen && <div className="community-more-menu" id="community-more-menu">
            <Link to="/c/$slug/conversations" params={params} onClick={closeMore}>Conversations</Link>
            <Link to="/c/$slug/members" params={params} onClick={closeMore}>Members</Link>
            <Link to="/c/$slug/profile" params={params} onClick={closeMore}>Profile</Link>
            {community.membership.role === "owner" && <>
              <Link to="/c/$slug/invitations" params={params} onClick={closeMore}>Invitations</Link>
              <Link to="/c/$slug/admin" params={params} onClick={closeMore}>Admin</Link>
            </>}
          </div>}
        </div>
      </nav>
      <Outlet key={community.id} />
    </div>
  );
}

function NavIcon({ name }: { name: "home" | "calendar" | "chat" | "more" }) {
  const paths = {
    home: <path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1Z" />,
    calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M7 3v4M17 3v4M3 10h18" /></>,
    chat: <><path d="M20 11.5a7.5 7.5 0 0 1-8 7.5 8.7 8.7 0 0 1-3.5-.7L4 20l1.4-3.8A7.3 7.3 0 0 1 4 11.5 7.5 7.5 0 0 1 12 4a7.5 7.5 0 0 1 8 7.5Z" /><path d="M8 12h.01M12 12h.01M16 12h.01" /></>,
    more: <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>,
  } as const;
  return <svg aria-hidden="true" viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}
