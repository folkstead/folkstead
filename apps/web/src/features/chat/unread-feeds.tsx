import { Link, useRouter } from "@tanstack/react-router";
import { useId } from "react";
import { chatUnreadSummarySchema } from "@folkstead/contracts/chat";
import { Button, InlineError, Skeleton, SkeletonRegion, UnreadCount } from "@folkstead/ui/controls";
import { PanelHeading } from "@folkstead/ui/icons";
import { api, communityPath } from "../../api";
import { accessDenied, useLoad } from "../../state";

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

export function UnreadFeeds({ communityId, slug }: { communityId: string; slug: string }) {
  const router = useRouter();
  const id = useId();
  const { state, reloading, reload } = useLoad(
    (signal) => api(communityPath(communityId) + "/chat/unread", chatUnreadSummarySchema, { signal, cache: "no-store" }),
    {
      key: communityId,
      onError: async (error) => {
        if (!accessDenied(error)) return;
        try {
          await router.invalidate();
        } catch {
          // The error state and retry stay visible if revalidation itself fails.
        }
      },
    },
  );

  const failed = state.status === "error";
  const errorId = id + "-error";
  return (
    <section aria-labelledby="community-home-unread">
      <PanelHeading icon="megaphone"><h2 id="community-home-unread">Announcements & Chat</h2></PanelHeading>
      <ul className="item-rows" aria-busy={state.status === "loading"}>
        {feeds.map(({ feed, name, to, one, many }) => {
          const count = state.status === "ready" ? state.data[feed] : undefined;
          const loading = state.status === "loading";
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
      {state.status === "loading" && <SkeletonRegion label="Checking unread activity" />}
      {failed && <div className="row">
        <InlineError id={errorId}>We couldn’t load unread activity.</InlineError>
        <Button variant="secondary" pending={reloading} aria-describedby={errorId} onClick={reload}>Try again</Button>
      </div>}
    </section>
  );
}
