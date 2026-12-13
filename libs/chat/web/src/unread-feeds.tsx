import { Link } from "@tanstack/react-router";
import { useId } from "react";
import { hasFeature } from "@folkstead/contracts/features";
import type { ChatUnreadSummary } from "#chat/contracts";
import { Button, InlineError, Skeleton, SkeletonRegion, UnreadCount } from "@folkstead/ui/controls";
import { PanelHeading } from "@folkstead/ui/icons";
import type { HomeCardProps } from "#platform/web";

const displayLimit = 99;
const feeds = [
  { feed: "announcements", name: "Announcements", to: "/c/$slug/chat/announcements", one: "unread announcement", many: "unread announcements" },
  { feed: "community", name: "Community Chat", to: "/c/$slug/chat", one: "unread message", many: "unread messages" },
] as const;

function shown(count: number) {
  return count > displayLimit ? displayLimit + "+" : String(count);
}

function status(count: number | undefined, one: string, many: string) {
  if (count === undefined) return "\u00a0";
  if (count === 0) return "You’re caught up.";
  return shown(count) + " " + (count === 1 ? one : many);
}

/** Home's Announcements & Chat section. Home reads the counts with its one request, so the section shows what Home gives it. */
export function UnreadFeeds({ community, load, onRetry }: HomeCardProps<ChatUnreadSummary>) {
  const id = useId();
  const { slug } = community;
  const shownFeeds = feeds.filter(({ feed }) => feed !== "announcements" || hasFeature(community, "announcements"));
  const errorId = id + "-error";
  return (
    <section aria-labelledby="community-home-unread">
      <PanelHeading icon="megaphone"><h2 id="community-home-unread">{shownFeeds.length === feeds.length ? "Announcements & Chat" : "Community Chat"}</h2></PanelHeading>
      <ul className="item-rows" aria-busy={load.status === "loading"}>
        {shownFeeds.map(({ feed, name, to, one, many }) => {
          const count = load.status === "ready" ? load.data[feed] : undefined;
          const loading = load.status === "loading";
          const text = status(count, one, many);
          const titleId = `${id}-${feed}-title`;
          const statusId = `${id}-${feed}-status`;
          const described = !loading && text !== "\u00a0";
          return (
            <li key={feed}>
              <Link to={to} params={{ slug }} aria-labelledby={titleId} aria-describedby={described ? statusId : undefined}>
                <span id={titleId} className="item-title">{name}</span>
                <span id={statusId} className="hint">{loading ? <Skeleton shape="inline" width="8rem" /> : text}</span>
                {count !== undefined && count > 0 && <UnreadCount>{shown(count)}</UnreadCount>}
              </Link>
            </li>
          );
        })}
      </ul>
      {load.status === "loading" && <SkeletonRegion label="Checking unread activity" />}
      {load.status === "error" && <div className="row">
        <InlineError id={errorId}>We couldn’t load unread activity.</InlineError>
        <Button variant="secondary" pending={load.retrying} aria-describedby={errorId} onClick={onRetry}>Try again</Button>
      </div>}
    </section>
  );
}
