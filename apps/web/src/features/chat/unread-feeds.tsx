import { Link, useRouter } from "@tanstack/react-router";
import { useEffect, useId, useState } from "react";
import { chatUnreadSummarySchema } from "../../../../../libs/contracts/src/chat";
import type { ChatUnreadSummary } from "../../../../../libs/contracts/src/chat";
import { Button, Skeleton, SkeletonRegion, UnreadCount } from "../../../../../libs/ui/src/controls";
import { PanelHeading } from "../../../../../libs/ui/src/icons";
import { api, ApiError, communityPath } from "../../api";

type Load = { status: "loading" | "error" | "retrying" } | { status: "ready"; data: ChatUnreadSummary };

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
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function read() {
      try {
        const data = await api(communityPath(communityId) + "/chat/unread", chatUnreadSummarySchema, { signal: controller.signal, cache: "no-store" });
        if (!controller.signal.aborted) setLoad({ status: "ready", data });
      } catch (error) {
        if (controller.signal.aborted) return;
        setLoad({ status: "error" });
        if (error instanceof ApiError && (error.status === 401 || error.status === 403 || error.status === 404)) {
          try {
            await router.invalidate();
          } catch {
            // The error state and retry stay visible if revalidation itself fails.
          }
        }
      }
    }
    void read();
    return () => controller.abort();
  }, [attempt, communityId, router]);

  const failed = load.status === "error" || load.status === "retrying";
  const errorId = id + "-error";
  return (
    <section aria-labelledby="community-home-unread">
      <PanelHeading icon="megaphone"><h2 id="community-home-unread">Announcements & Chat</h2></PanelHeading>
      <ul className="item-rows" aria-busy={load.status === "loading"}>
        {feeds.map(({ feed, name, to, one, many }) => {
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
      {failed && <div className="row">
        <p id={errorId} className="error" role="alert">We couldn’t load unread activity.</p>
        <Button variant="secondary" pending={load.status === "retrying"} aria-describedby={errorId} onClick={() => {
          setLoad({ status: "retrying" });
          setAttempt((value) => value + 1);
        }}>Try again</Button>
      </div>}
    </section>
  );
}
