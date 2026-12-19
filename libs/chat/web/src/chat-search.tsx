import { useEffect, useRef, useState } from "react";
import type { FormEvent, MouseEvent } from "react";
import { chatPhotoQuote, chatSearchPageSchema } from "#chat/contracts";
import type { ChatFeed, ChatMessage } from "@folkstead/contracts/chat";
import type { Community } from "@folkstead/contracts/community";
import { hasFeature } from "@folkstead/contracts/features";
import { messagePlainText } from "@folkstead/contracts/message-markdown";
import { Button, Field, InlineError, PageHeader, Skeleton, SkeletonRegion } from "@folkstead/ui/controls";
import { accessDenied, api, communityPath, formatNearPosted, NearTime, openEventStream, rememberCount, skeletonCount } from "#platform/web";

function link(event: MouseEvent<HTMLAnchorElement>, navigate: (url: string) => void) {
  if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  navigate(event.currentTarget.pathname + event.currentTarget.search);
}

function searchUrl(slug: string, q: string, cursor?: string) {
  const query = new URLSearchParams({ q });
  if (cursor) query.set("cursor", cursor);
  return `/c/${encodeURIComponent(slug)}/chat/search?${query.toString()}`;
}

function contextUrl(slug: string, message: ChatMessage) {
  return `/c/${encodeURIComponent(slug)}/chat${message.feed === "announcements" ? "/announcements" : ""}?message=${encodeURIComponent(message.id)}`;
}

function excerpt(body: string | null, q: string) {
  if (!body) return "";
  const match = body.toLocaleLowerCase().indexOf(q.toLocaleLowerCase());
  const start = Math.max(0, match - 80);
  const end = Math.min(body.length, start + 240);
  return (start ? "…" : "") + body.slice(start, end) + (end < body.length ? "…" : "");
}

export function ChatSearchPage({ community, q, cursor, navigate }: {
  community: Community; q: string; cursor?: string; navigate: (url: string) => void;
}) {
  const [draft, setDraft] = useState(q);
  const [items, setItems] = useState<ChatMessage[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(q));
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const seen = useRef({ community: 0, announcements: 0 });
  const pending = useRef(false);
  const inFlight = useRef(false);
  const dirty = useRef(false);
  const base = communityPath(community.id) + "/chat";
  const announcementsOn = hasFeature(community, "announcements");

  function invalidate() {
    if (inFlight.current) dirty.current = true;
    else setRefresh((value) => value + 1);
  }

  useEffect(() => {
    if (!q) { setItems([]); return; }
    const controller = new AbortController();
    inFlight.current = true;
    setLoading(true);
    const query = new URLSearchParams({ q });
    if (cursor) query.set("cursor", cursor);
    void api(base + "/search?" + query.toString(), chatSearchPageSchema, { signal: controller.signal }).then((page) => {
      if (controller.signal.aborted) return;
      seen.current = page.changeCursors;
      rememberCount("chat-search", community.id, page.items.length);
      setItems(page.items);
      setNextCursor(page.nextCursor);
      setError("");
    }).catch((caught: unknown) => {
      if (controller.signal.aborted) return;
      if (accessDenied(caught)) {
        setItems([]);
        setNextCursor(null);
        setError("Search is unavailable for this community.");
      } else { setNextCursor(null); setError("We couldn’t search messages. Try again."); }
    }).finally(() => {
      if (controller.signal.aborted) return;
      inFlight.current = false;
      setLoading(false);
      if (dirty.current) { dirty.current = false; setRefresh((value) => value + 1); }
    });
    return () => controller.abort();
  }, [base, community.id, q, cursor, refresh]);

  useEffect(() => {
    if (!q) return;
    const streams: EventSource[] = [];
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    const wake = (feed: ChatFeed, event: Event) => {
      let head: number | undefined;
      if (event instanceof MessageEvent && typeof event.data === "string") {
        try { const parsed: unknown = JSON.parse(event.data); if (typeof parsed === "object" && parsed !== null && "head" in parsed && typeof parsed.head === "number") head = parsed.head; } catch { /* A wakeup without a readable head still invalidates results. */ }
      }
      if (head === undefined || head > seen.current[feed]) invalidate();
    };
    for (const feed of announcementsOn ? ["community", "announcements"] as const : ["community"] as const) {
      const stream = openEventStream(base + "/" + feed + "/events");
      stream.addEventListener("wakeup", (event) => wake(feed, event));
      stream.addEventListener("open", () => { if (pending.current) invalidate(); pending.current = true; });
      stream.addEventListener("error", () => {
        if (retryTimer) return;
        retryTimer = setTimeout(() => { retryTimer = undefined; invalidate(); }, 500);
      });
      streams.push(stream);
    }
    const revalidate = () => { if (document.visibilityState !== "hidden") invalidate(); };
    window.addEventListener("focus", revalidate);
    window.addEventListener("online", revalidate);
    document.addEventListener("visibilitychange", revalidate);
    return () => {
      for (const stream of streams) stream.close();
      if (retryTimer) clearTimeout(retryTimer);
      window.removeEventListener("focus", revalidate);
      window.removeEventListener("online", revalidate);
      document.removeEventListener("visibilitychange", revalidate);
    };
  }, [base, q, announcementsOn]);

  function submit(event: FormEvent) {
    event.preventDefault();
    const term = draft.trim();
    if (term.length < 1 || term.length > 200) return;
    navigate(searchUrl(community.slug, term));
  }

  return <section className="chat-page chat-search-page">
    <PageHeader eyebrow={community.name} title="Search Messages" plain
      back={{ label: "Chat", link: <a href={`/c/${encodeURIComponent(community.slug)}/chat`} onClick={(event) => link(event, navigate)} /> }} />
    <div className="chat-workspace">
      <nav className="chat-feeds" aria-label="Chat feeds">
        <a href={`/c/${encodeURIComponent(community.slug)}/chat`} onClick={(event) => link(event, navigate)}>Community Chat</a>
        {announcementsOn && <a href={`/c/${encodeURIComponent(community.slug)}/chat/announcements`} onClick={(event) => link(event, navigate)}>Announcements</a>}
        <a href={`/c/${encodeURIComponent(community.slug)}/chat/search`} aria-current="page" onClick={(event) => link(event, navigate)}>Search Messages</a>
      </nav>
      <div className="chat-panel panel chat-search-panel">
        <form className="chat-search-form" onSubmit={submit}>
          <Field label="Search messages" controlProps={{ value: draft, onChange: (event) => setDraft(event.target.value), maxLength: 200, required: true }} />
          <Button type="submit" disabled={!draft.trim() || draft.trim().length > 200}>Search</Button>
        </form>
        <p className="hint">{announcementsOn ? "Search Community Chat and Announcements in " : "Search Community Chat in "}{community.name}.</p>
        <p className="chat-search-reports"><a href={`/c/${encodeURIComponent(community.slug)}/chat/reports/mine`} onClick={(event) => link(event, navigate)}>My Reports</a></p>
        <div className="chat-search-results" role="region" aria-label="Search results" aria-busy={loading}>
          {loading && items.length === 0 && <SkeletonRegion label="Searching messages">
            {Array.from({ length: skeletonCount("chat-search", community.id) }, (_, result) => <article className="chat-search-result" key={result} aria-hidden="true">
              <p><strong><Skeleton shape="inline" width="9rem" /></strong></p>
              <p className="meta"><Skeleton shape="inline" width="13rem" /></p>
              <p className="reading-text"><Skeleton shape="inline" width={result % 2 ? "70%" : "90%"} /></p>
              <a><Skeleton shape="inline" width="10rem" /></a>
            </article>)}
          </SkeletonRegion>}
          {error && <div className="row"><InlineError>{error}</InlineError><Button variant="secondary" onClick={() => setRefresh((value) => value + 1)}>Retry search</Button></div>}
          {!loading && !error && q && items.length === 0 && <p className="hint">No messages found.</p>}
          {!error && items.map((item) => <article className="chat-search-result" key={item.id}>
            <p><strong>{item.feed === "community" ? "Community Chat" : "Announcements"}</strong></p>
            <p className="meta">{item.author?.displayName ?? "Former member"} · <NearTime at={item.createdAt} format={formatNearPosted} /></p>
            <p className="reading-text">{item.body ? excerpt(messagePlainText(item.body) || item.body, q) : item.photo ? chatPhotoQuote : ""}</p>
            <a href={contextUrl(community.slug, item)} onClick={(event) => link(event, navigate)}>View in conversation</a>
          </article>)}
          <div className="row chat-search-pages">
            {cursor && <a href={searchUrl(community.slug, q)} aria-disabled={loading} onClick={(event) => loading ? event.preventDefault() : link(event, navigate)}>Back to newest results</a>}
            {nextCursor && <a href={searchUrl(community.slug, q, nextCursor)} aria-disabled={loading} onClick={(event) => loading ? event.preventDefault() : link(event, navigate)}>Earlier results</a>}
          </div>
        </div>
      </div>
    </div>
  </section>;
}
