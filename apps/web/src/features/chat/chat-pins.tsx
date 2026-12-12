import { useState } from "react";
import { chatPinsPageSchema } from "@folkstead/contracts/chat";
import type { ChatFeed } from "@folkstead/contracts/chat";
import type { Community } from "@folkstead/contracts/community";
import { Button, InlineError } from "@folkstead/ui/controls";
import { api } from "../../api";
import { accessDenied, useLoad } from "../../state";
import { messageExcerpt } from "@folkstead/contracts/message-markdown";
import { clientLink, feedUrl } from "./chat-links";
import { attachmentQuote } from "./thread-messages";
import { formatPostedAt } from "../../posted-at";

export function PinnedMessages({ community, feed, feedBase, navigate, refresh }: {
  community: Community; feed: ChatFeed; feedBase: string; navigate: ((url: string) => void) | undefined; refresh: number;
}) {
  const base = feedBase + "/pins";
  const [pageCursor, setPageCursor] = useState<string | null>(null);
  // Once access is denied, nothing reloads until the member asks to retry.
  const [denied, setDenied] = useState(false);
  const { state, data: page, reloading, reload } = useLoad(
    (signal) => api(base + (pageCursor ? "?cursor=" + encodeURIComponent(pageCursor) : ""), chatPinsPageSchema, { signal }),
    {
      key: base,
      revision: (pageCursor ?? "") + ":" + refresh,
      enabled: !denied,
      refreshOnFocus: true,
      onError: (caught) => { if (accessDenied(caught)) setDenied(true); },
    },
  );
  const error = state.status === "error";
  const loading = state.status === "loading" || reloading;
  const items = denied ? [] : page?.items ?? [];
  const nextCursor = denied ? null : page?.nextCursor ?? null;
  const loaded = page !== undefined;

  // Nothing to show: no strip while the first load is in flight, or when the first page is empty.
  if (!error && (!loaded || (items.length === 0 && !pageCursor))) return null;
  return <div className="chat-pins-shell"><details className="chat-pins">
    <summary><svg className="chat-pin-icon" aria-hidden="true" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 17v5M9 3h6l-1 6 3 4H7l3-4z" /></svg>Pinned Messages</summary>
    <div className="chat-pins-content">
      {loaded && items.length === 0 && !loading && !error && <p className="hint">No pinned messages yet.</p>}
      {loaded && items.map((item) => <div className="chat-pin" key={item.id}>
        <p className="meta"><span className="author">{item.author?.displayName ?? "Former member"}</span> · <time dateTime={item.createdAt}>{formatPostedAt(item.createdAt)}</time></p>
        <p className="reading-text">{item.body === null ? attachmentQuote(item) : messageExcerpt(item.body, 180)}</p>
        <a href={feedUrl(community.slug, feed, item.id)} onClick={clientLink(navigate)}>View in conversation</a>
      </div>)}
      <div className="row">{loaded && pageCursor && <Button type="button" variant="secondary" disabled={loading} onClick={() => setPageCursor(null)}>Back to newest pins</Button>}
        {loaded && nextCursor && <Button type="button" variant="secondary" disabled={loading} onClick={() => setPageCursor(nextCursor)}>Earlier pins</Button>}</div>
      {error && <div className="row"><InlineError>We couldn’t load pinned messages.</InlineError><Button variant="secondary" onClick={() => {
        setDenied(false);
        reload();
      }}>Retry pinned messages</Button></div>}
    </div>
  </details>{loaded && items[0] && <p className="chat-pin-preview">{items[0].body === null ? attachmentQuote(items[0]) : messageExcerpt(items[0].body, 100)}</p>}</div>;
}
