import { Link, Outlet, useRouterState } from "@tanstack/react-router";
import { useEffect, useId, useRef, useState } from "react";
import type { Community } from "@folkstead/contracts/community";
import { Button, ChevronIcon, Chip, EmptyState, PageHeader, UnreadCount } from "@folkstead/ui/controls";
import { Icon } from "@folkstead/ui/icons";
import { communityPath } from "../api";
import { shownCount } from "../features/chat/chat-rail";
import { useChatNavUnread } from "../features/chat/chat-nav-unread";
import { useChatSounds } from "../features/chat/chat-sounds";
import { enterChatCommunity } from "../features/chat/draft-store";
import { urls } from "../native";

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

export function communityLogo(community: Pick<Community, "id" | "hasLogo" | "logoVersion">) {
  if (!community.hasLogo) return undefined;
  const path = communityPath(community.id) + "/logo";
  return urls.api(community.logoVersion ? path + "?v=" + encodeURIComponent(community.logoVersion) : path);
}

export function CommunitiesPage({ communities }: { communities: Community[] }) {
  const id = useId();
  const create = <Button asChild><Link to="/communities/new">Create a community</Link></Button>;
  return (
    <>
      <PageHeader title="Your Communities" barAction="plus" actions={communities.length ? create : undefined}>Choose where you’d like to spend time today.</PageHeader>
      {communities.length ? (
        <div className="stack">
          <div className="panel settings-list">
            <ul className="item-rows">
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
                    {community.membership.role === "owner" && <Chip tone="accent">Owner</Chip>}
                    <span className="hint">Your name here is {community.membership.displayName}.</span>
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <EmptyState title="No communities yet" action={create}>Create a community, or open an invitation link from someone you know.</EmptyState>
      )}
    </>
  );
}

export function CommunityFrame({ community }: { community: Community }) {
  enterChatCommunity(community.id);
  useChatSounds(community.id);
  const params = { slug: community.slug };
  const { href, pathname } = useRouterState({ select: (state) => state.location });
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const section = pathname.split("/")[3] ?? "";
  const unread = useChatNavUnread(community.id, pathname);
  const unreadId = useId();
  const chatBadge = unread > 0 ? <UnreadCount>{shownCount(unread)}</UnreadCount> : null;
  const chatDescription = unread > 0 ? unreadId : undefined;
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
      {unread > 0 && <span className="sr-only" id={unreadId}>{unread} unread in Chat</span>}
      <nav className="community-nav" aria-label="Community">
        <Link to="/c/$slug/home" params={params} activeOptions={{ exact: true }}>Home</Link>
        <Link to="/c/$slug/meetups" params={params}>Meetups</Link>
        <Link to="/c/$slug/chat" params={params} aria-describedby={chatDescription}>Chat{chatBadge}</Link>
        <Link to="/c/$slug/conversations" params={params}>Discussions</Link>
        <Link to="/c/$slug/members" params={params}>Members</Link>
        <Link to="/c/$slug/profile" params={params}>Profile</Link>
        {community.membership.role === "owner" && <Link to="/c/$slug/admin" params={params}>Admin</Link>}
      </nav>
      <nav className="community-mobile-nav" aria-label="Community mobile">
        <Link to="/c/$slug/home" params={params} activeOptions={{ exact: true }}>
          <NavIcon name="home" /> <span>Home</span>
        </Link>
        <Link to="/c/$slug/meetups" params={params}>
          <NavIcon name="calendar" /> <span>Meetups</span>
        </Link>
        <Link to="/c/$slug/chat" params={params} aria-describedby={chatDescription}>
          <NavIcon name="chat" /> <span>Chat</span>{chatBadge}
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
            <Link to="/c/$slug/conversations" params={params} onClick={closeMore}>Discussions</Link>
            <Link to="/c/$slug/members" params={params} onClick={closeMore}>Members</Link>
            <Link to="/c/$slug/profile" params={params} onClick={closeMore}>Profile</Link>
            {community.membership.role === "owner" && <Link to="/c/$slug/admin" params={params} onClick={closeMore}>Admin</Link>}
          </div>}
        </div>
      </nav>
      <Outlet key={community.id} />
    </div>
  );
}

function NavIcon({ name }: { name: "home" | "calendar" | "chat" | "more" }) {
  return <Icon name={name} size={19} />;
}
