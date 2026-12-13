import { Link, Outlet, useRouterState } from "@tanstack/react-router";
import { useEffect, useId, useRef, useState } from "react";
import type { Community } from "@folkstead/contracts/community";
import { hasFeature } from "@folkstead/contracts/features";
import { UnreadCount } from "@folkstead/ui/controls";
import { Icon } from "@folkstead/ui/icons";
import { shownCount, useChatNavUnread, useChatSounds } from "#chat/web";
import { enterChatCommunity } from "#messaging/web";

export function CommunityFrame({ community }: { community: Community }) {
  enterChatCommunity(community.id);
  useChatSounds(community.id);
  const params = { slug: community.slug };
  const { href, pathname } = useRouterState({ select: (state) => state.location });
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const section = pathname.split("/")[3] ?? "";
  const directory = hasFeature(community, "members-directory");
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
        {directory && <Link to="/c/$slug/members" params={params}>Members</Link>}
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
            {directory && <Link to="/c/$slug/members" params={params} onClick={closeMore}>Members</Link>}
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
