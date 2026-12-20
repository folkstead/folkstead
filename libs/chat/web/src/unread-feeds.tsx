import { Link } from "@tanstack/react-router";
import { useId } from "react";
import { hasFeature } from "@folkstead/contracts/features";
import type { ChatUnreadSummary } from "#chat/contracts";
import { Button, InlineError, SectionHeading, UnreadCount } from "@folkstead/ui/controls";
import type { HomeCardProps } from "#platform/web";

const feeds = [
  { feed: "announcements", name: "Announcements", to: "/c/$slug/chat/announcements", one: "unread announcement", many: "unread announcements" },
  { feed: "community", name: "Community Chat", to: "/c/$slug/chat", one: "unread message", many: "unread messages" },
] as const;

export function UnreadFeeds({ community, load, onRetry }: HomeCardProps<ChatUnreadSummary>) {
  const id = useId();
  if (load.status === "loading") return null;
  if (load.status === "error") return <section aria-labelledby="community-home-unread">
    <SectionHeading><h2 id="community-home-unread">Unread</h2></SectionHeading>
    <InlineError id={id}>We couldn’t load unread activity.</InlineError>
    <Button variant="secondary" pending={load.retrying} aria-describedby={id} onClick={onRetry}>Try again</Button>
  </section>;
  const counts = load.data;
  const entries = feeds.filter(({ feed }) => counts[feed] > 0 && (feed !== "announcements" || hasFeature(community, "announcements")));
  if (entries.length === 0) return null;
  return <section aria-labelledby="community-home-unread">
    <SectionHeading><h2 id="community-home-unread">Unread</h2></SectionHeading>
    <ul className="panel item-rows">
      {entries.map(({ feed, name, to, one, many }) => {
        const count = counts[feed];
        const titleId = `${id}-${feed}-title`;
        const statusId = `${id}-${feed}-status`;
        return <li key={feed}>
          <Link to={to} params={{ slug: community.slug }} className="home-unread-row" aria-labelledby={titleId} aria-describedby={statusId}>
            <span id={titleId} className="item-title">{name}</span>
            <span id={statusId} className="hint">{count > 99 ? "99+" : count} {count === 1 ? one : many}</span>
            <span aria-hidden="true"><UnreadCount>{count > 99 ? "99+" : count}</UnreadCount></span>
          </Link>
        </li>;
      })}
    </ul>
  </section>;
}
