import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { FormEvent, MouseEvent } from "react";
import { chatChangesSchema, chatMessageSchema, chatPageSchema, chatQuoteExcerptLength, chatReadPositionSchema } from "../../../../../libs/contracts/src/chat";
import type { ChatFeed, ChatMessage, ChatPage } from "../../../../../libs/contracts/src/chat";
import type { Community } from "../../../../../libs/contracts/src/community";
import { Button, Field } from "../../../../../libs/ui/src/controls";
import { ApiError, api, communityPath } from "../../api";
import { Intro } from "../../routes/communities";
import { chatDraft, chatOutbound, chatReply, chatScopeGeneration, enterChatCommunity, isActiveChatCommunity, saveChatDraft, saveChatOutbound, saveChatReply, subscribeChatAttempt } from "./draft-store";
import "./chat.css";

export function chatPath(communityId: string, feed: ChatFeed) {
  return communityPath(communityId) + "/chat/" + feed;
}

function feedUrl(slug: string, feed: ChatFeed, message?: string) {
  const path = "/c/" + encodeURIComponent(slug) + "/chat" + (feed === "announcements" ? "/announcements" : "");
  return path + (message ? "?message=" + encodeURIComponent(message) : "");
}

function clientLink(navigate: ((url: string) => void) | undefined) {
  return (event: MouseEvent<HTMLAnchorElement>) => {
    if (!navigate || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(event.currentTarget.pathname + event.currentTarget.search);
  };
}

function newerQuote(left: ChatMessage["quote"], right: ChatMessage["quote"]) {
  if (!left) return right;
  if (!right) return left;
  return right.version > left.version ? right : left;
}

function newerMessage(left: ChatMessage | undefined, right: ChatMessage) {
  if (!left || right.version > left.version) return right;
  if (right.version < left.version) return left;
  return { ...right, quote: newerQuote(left.quote, right.quote) };
}

export function mergeMessages(current: ChatMessage[], incoming: ChatMessage[], sources = new Map<string, ChatMessage>()) {
  const merged = new Map(current.map((message) => [message.id, message]));
  for (const next of incoming) {
    merged.set(next.id, newerMessage(merged.get(next.id), next));
    sources.set(next.id, newerMessage(sources.get(next.id), next));
  }
  for (const [id, loaded] of merged) {
    const quote = loaded.quote;
    const source = quote && sources.get(quote.messageId);
    if (source && quote && source.version > quote.version) {
      merged.set(id, { ...loaded, quote: {
        messageId: source.id,
        version: source.version,
        body: source.removed ? null : source.body?.slice(0, chatQuoteExcerptLength) ?? null,
        edited: source.edited,
        unavailable: source.removed,
      } });
    }
  }
  return [...merged.values()].sort((left, right) => left.sequence - right.sequence);
}

function formatTime(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

function MessageActions({ message, community, feed, canPost, onReply, onChanged }: {
  message: ChatMessage;
  community: Community;
  feed: ChatFeed;
  canPost: boolean;
  onReply: () => void;
  onChanged: (message: ChatMessage) => void;
}) {
  const [mode, setMode] = useState<"none" | "edit" | "remove">("none");
  const [body, setBody] = useState(message.body ?? "");
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [stale, setStale] = useState(false);
  const [reviewedVersion, setReviewedVersion] = useState(message.version);
  const [copyStatus, setCopyStatus] = useState("");
  const attempt = useRef<{ payload: string; key: string }>();
  const canRemove = message.isOwn || community.membership.role === "owner";
  const path = chatPath(community.id, feed) + "/messages/" + encodeURIComponent(message.id);

  async function copyLink() {
    setCopyStatus("");
    try {
      if (!navigator.clipboard) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(location.origin + feedUrl(community.slug, feed, message.id));
      setCopyStatus("Link copied.");
    } catch {
      setCopyStatus("We couldn’t copy the link. Copy it from your browser’s address bar instead.");
    }
  }

  async function mutate(kind: "edit" | "remove") {
    setPending(true);
    setError("");
    const payload = JSON.stringify(kind === "edit"
      ? { body, expectedVersion: reviewedVersion }
      : { expectedVersion: reviewedVersion, ...(reason.trim() ? { reason } : {}) });
    if (attempt.current?.payload !== payload) attempt.current = { payload, key: crypto.randomUUID() };
    const operationKey = attempt.current.key;
    try {
      const next = await api(path, chatMessageSchema, {
        method: kind === "edit" ? "PATCH" : "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(kind === "edit"
          ? { body, expectedVersion: reviewedVersion, operationKey }
          : { expectedVersion: reviewedVersion, operationKey, ...(reason.trim() ? { reason } : {}) }),
      });
      attempt.current = undefined;
      onChanged(next);
      setMode("none");
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === "CHAT_VERSION_CONFLICT") {
        setError("This message changed. Your draft is still here; review the latest message before saving again.");
        setStale(true);
      } else {
        setError("We couldn’t save that change. Try again.");
      }
    } finally {
      setPending(false);
    }
  }

  return <>
    <details className="chat-actions">
      <summary>Actions</summary>
      <div className="row">
        {canPost && !message.removed && <Button variant="secondary" onClick={onReply}>Reply</Button>}
        <Button variant="secondary" onClick={() => void copyLink()}>Copy link</Button>
        {canPost && message.isOwn && !message.removed && <Button variant="secondary" onClick={() => { setBody(message.body ?? ""); setReviewedVersion(message.version); setStale(false); attempt.current = undefined; setMode("edit"); }}>Edit</Button>}
        {canRemove && !message.removed && <Button variant="secondary" className="chat-remove" onClick={() => { setReviewedVersion(message.version); setStale(false); attempt.current = undefined; setMode("remove"); }}>Remove</Button>}
      </div>
    </details>
    {copyStatus && <p className={copyStatus === "Link copied." ? "hint" : "error"} role="status">{copyStatus}</p>}
    {mode === "edit" && <form className="chat-inline-form form-stack" onSubmit={(event) => { event.preventDefault(); void mutate("edit"); }}>
      <Field as="textarea" label="Edit message" error={error || undefined} controlProps={{ value: body, onChange: (event) => setBody(event.target.value), maxLength: 2_000, required: true }} />
      {stale && <Button type="button" variant="secondary" onClick={() => { setReviewedVersion(message.version); setStale(false); setError(""); attempt.current = undefined; }}>Review latest message</Button>}
      <div className="row"><Button type="submit" disabled={pending || stale}>Save changes</Button><Button type="button" variant="secondary" onClick={() => setMode("none")}>Cancel</Button></div>
    </form>}
    {mode === "remove" && <form className="chat-inline-form form-stack" onSubmit={(event) => { event.preventDefault(); void mutate("remove"); }}>
      {!message.isOwn && <Field label="Reason" error={error || undefined} controlProps={{ value: reason, onChange: (event) => setReason(event.target.value), maxLength: 500, required: true }} />}
      {message.isOwn && error && <p className="error" role="alert">{error}</p>}
      {stale && <Button type="button" variant="secondary" onClick={() => { setReviewedVersion(message.version); setStale(false); setError(""); attempt.current = undefined; }}>Review latest message</Button>}
      <div className="row"><Button type="submit" disabled={pending || stale || (!message.isOwn && !reason.trim())}>Remove message</Button><Button type="button" variant="secondary" onClick={() => setMode("none")}>Cancel</Button></div>
    </form>}
  </>;
}

function ChatMessageRow({ message, community, feed, canPost, navigate, highlighted, onReply, onChanged }: {
  message: ChatMessage;
  community: Community;
  feed: ChatFeed;
  canPost: boolean;
  navigate: ((url: string) => void) | undefined;
  highlighted: boolean;
  onReply: () => void;
  onChanged: (message: ChatMessage) => void;
}) {
  return <article className="chat-message" id={"message-" + message.id} data-sequence={message.sequence} data-highlighted={highlighted || undefined}>
    {message.quote && <blockquote className="chat-quote"><a href={feedUrl(community.slug, feed, message.quote.messageId)} onClick={clientLink(navigate)}>
      <p>{message.quote.unavailable ? "Original message unavailable" : message.quote.body}</p>
      {message.quote.edited && !message.quote.unavailable && <span className="meta">Edited</span>}
    </a></blockquote>}
    <div className="row spread chat-message-meta">
      <p><span className="author">{message.author?.displayName ?? "Former member"}</span>{message.edited && !message.removed && <span className="meta"> · Edited</span>}</p>
      <time className="meta" dateTime={message.createdAt}>{formatTime(message.createdAt)}</time>
    </div>
    <p className="reading-text">{message.removed ? "Message removed" : message.body}</p>
    <MessageActions message={message} community={community} feed={feed} canPost={canPost} onReply={onReply} onChanged={onChanged} />
  </article>;
}

export function ChatPageView({ community, feed, initial, contextMessageId, navigate }: {
  community: Community;
  feed: ChatFeed;
  initial: ChatPage;
  contextMessageId: string | undefined;
  navigate?: ((url: string) => void) | undefined;
}) {
  enterChatCommunity(community.id);
  const scopeGeneration = chatScopeGeneration();
  const key = community.id + ":" + initial.viewerMembershipId + ":" + feed;
  const base = chatPath(community.id, feed);
  const [messages, setMessages] = useState(initial.items);
  const [draft, setDraft] = useState(() => chatDraft(key));
  const [reply, setReplyState] = useState<ChatMessage | undefined>(() => chatReply(key));
  const [outbound, setOutboundState] = useState(() => chatOutbound(key));
  const [olderPending, setOlderPending] = useState(false);
  const [hasOlder, setHasOlder] = useState(initial.hasOlder);
  const [hasNewer, setHasNewer] = useState(initial.hasNewer);
  const [cursor, setCursor] = useState(initial.changeCursor);
  const [readSequence, setReadSequence] = useState(initial.readSequence);
  const [catchupError, setCatchupError] = useState("");
  const [awayFromBottom, setAwayFromBottom] = useState(false);
  const timeline = useRef<HTMLDivElement>(null);
  const unreadStart = useRef(initial.firstUnreadSequence);
  const mounted = useRef(true);
  const sending = useRef<{ body: string; quoteMessageId?: string; key: string }>();
  const catching = useRef(false);
  const catchAgain = useRef(false);
  const visibleSequences = useRef(new Set<number>());
  const cursorRef = useRef(cursor);
  const hasNewerRef = useRef(hasNewer);
  const messagesRef = useRef(messages);
  const awayRef = useRef(awayFromBottom);
  const readRef = useRef(readSequence);
  const contextRef = useRef(contextMessageId);
  const reads = useRef(new AbortController());
  const catchUpRef = useRef<() => Promise<void>>(() => Promise.resolve());
  const advanceReadRef = useRef<() => Promise<void>>(() => Promise.resolve());
  const pendingAnchor = useRef<{ id: string; offset: number; bottom: boolean }>();
  const initialPositioned = useRef(false);
  const quoteSources = useRef(new Map<string, ChatMessage>());
  const known = useRef(new Map(initial.items.map((message) => [message.id, message])));
  cursorRef.current = cursor;
  hasNewerRef.current = hasNewer;
  messagesRef.current = messages;
  awayRef.current = awayFromBottom;
  readRef.current = readSequence;
  contextRef.current = contextMessageId;
  saveChatDraft(key, draft);
  function setReply(value: ChatMessage | undefined) {
    saveChatReply(key, value);
    setReplyState(value);
  }
  function setOutbound(value: ReturnType<typeof chatOutbound>) {
    saveChatOutbound(key, value);
    if (mounted.current) {
      captureAnchor();
      setOutboundState(value);
    }
  }

  useEffect(() => {
    mounted.current = true;
    reads.current = new AbortController();
    return () => { mounted.current = false; reads.current.abort(); };
  }, [base]);
  useEffect(() => subscribeChatAttempt(key, () => {
    if (mounted.current) {
      setOutboundState(chatOutbound(key));
      setReplyState(chatReply(key));
    }
  }), [key]);
  useEffect(() => {
    remember(initial.items);
    captureAnchor();
    setMessages((current) => {
      const next = safeMerge(current, initial.items);
      messagesRef.current = next;
      return next;
    });
    setHasOlder((current) => current || initial.hasOlder);
    hasNewerRef.current = initial.hasNewer;
    setHasNewer(initial.hasNewer);
    cursorRef.current = Math.max(cursorRef.current, initial.changeCursor);
    setCursor((current) => Math.max(current, initial.changeCursor));
    readRef.current = Math.max(readRef.current, initial.readSequence);
    setReadSequence((current) => Math.max(current, initial.readSequence));
  }, [initial]);

  useLayoutEffect(() => {
    if (initialPositioned.current) return;
    initialPositioned.current = true;
    const target = contextMessageId
      ? document.getElementById("message-" + contextMessageId)
      : initial.firstUnreadSequence === null ? null : timeline.current?.querySelector<HTMLElement>(`[data-sequence="${initial.firstUnreadSequence}"]`);
    if (target && "scrollIntoView" in target) target.scrollIntoView({ block: "center" });
    else if (timeline.current) timeline.current.scrollTop = timeline.current.scrollHeight;
  }, [contextMessageId, initial.firstUnreadSequence]);

  function captureAnchor() {
    const host = timeline.current;
    if (!host) return;
    const hostTop = host.getBoundingClientRect().top;
    const first = [...host.querySelectorAll<HTMLElement>("article[id]")].find((row) => row.getBoundingClientRect().bottom > hostTop);
    pendingAnchor.current = first ? {
      id: first.id,
      offset: first.getBoundingClientRect().top - hostTop,
      bottom: host.scrollHeight - host.scrollTop - host.clientHeight <= 24,
    } : undefined;
  }

  useLayoutEffect(() => {
    const anchor = pendingAnchor.current;
    const host = timeline.current;
    if (!anchor || !host) return;
    pendingAnchor.current = undefined;
    if (anchor.bottom) host.scrollTop = host.scrollHeight;
    else {
      const row = document.getElementById(anchor.id);
      if (row) host.scrollTop += row.getBoundingClientRect().top - host.getBoundingClientRect().top - anchor.offset;
    }
  }, [messages, outbound]);

  function remember(incoming: ChatMessage[]) {
    for (const message of incoming) {
      known.current.set(message.id, newerMessage(known.current.get(message.id), message));
    }
  }

  function safeMerge(current: ChatMessage[], incoming: ChatMessage[]) {
    remember(incoming);
    const protectedIncoming = incoming.map((message) => known.current.get(message.id) ?? message);
    return mergeMessages(current, protectedIncoming, quoteSources.current);
  }

  async function reloadWindow() {
    const host = timeline.current;
    const firstId = host?.querySelector<HTMLElement>("article[id]")?.id.replace(/^message-/, "");
    const around = contextRef.current ?? firstId;
    const query = around ? "?around=" + encodeURIComponent(around) : "";
    const page = await api(base + "/messages" + query, chatPageSchema, { signal: reads.current.signal });
    if (!mounted.current) return;
    captureAnchor();
    remember(page.items);
    cursorRef.current = page.changeCursor;
    setCursor(page.changeCursor);
    setMessages(page.items.map((message) => known.current.get(message.id) ?? message));
    messagesRef.current = page.items;
    hasNewerRef.current = page.hasNewer;
    setHasNewer(page.hasNewer);
    setHasOlder(page.hasOlder);
    readRef.current = Math.max(readRef.current, page.readSequence);
    setReadSequence(readRef.current);
  }

  async function catchUp() {
    if (catching.current) {
      catchAgain.current = true;
      return;
    }
    catching.current = true;
    setCatchupError("");
    let after = cursorRef.current;
    let through: number | undefined;
    try {
      do {
        const query = new URLSearchParams({ after: String(after) });
        if (through !== undefined) query.set("through", String(through));
        const page = await api(base + "/changes?" + query.toString(), chatChangesSchema, { signal: reads.current.signal });
        through = page.capturedCursor;
        if (!mounted.current) return;
        if (page.resetRequired) {
          await reloadWindow();
          return;
        }
        const changes = page.changes;
        remember(changes.map((change) => change.message));
        const currentMessages = messagesRef.current;
        const loaded = new Set(currentMessages.map((message) => message.id));
        const unseen = changes.some((change) => change.kind === "created" && !loaded.has(change.message.id) && change.message.sequence > (currentMessages.at(-1)?.sequence ?? 0));
        const hadGap = hasNewerRef.current;
        if (unseen && (awayRef.current || hadGap)) {
          hasNewerRef.current = true;
          setHasNewer(true);
        }
        captureAnchor();
        setMessages((current) => {
          const allowed = new Set(current.map((message) => message.id));
          for (const change of changes) if (
            change.kind === "created" && !hadGap && change.message.sequence > (current.at(-1)?.sequence ?? 0)
          ) allowed.add(change.message.id);
          const next = safeMerge(current, changes.map((change) => change.message)).filter((message) => allowed.has(message.id));
          messagesRef.current = next;
          return next;
        });
        after = page.nextCursor;
        cursorRef.current = after;
        setCursor(after);
        if (!page.hasMore) break;
      } while (mounted.current);
    } catch (error) {
      if (mounted.current && !(error instanceof DOMException && error.name === "AbortError")) setCatchupError("We couldn’t catch up. Try again.");
    } finally {
      catching.current = false;
      if (catchAgain.current && mounted.current) {
        catchAgain.current = false;
        void catchUp();
      }
    }
  }
  catchUpRef.current = catchUp;

  async function refreshRead() {
    try {
      const position = await api(base + "/read", chatReadPositionSchema, { signal: reads.current.signal });
      if (mounted.current) {
        readRef.current = Math.max(readRef.current, position.sequence);
        setReadSequence(readRef.current);
      }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) return;
    }
  }

  useEffect(() => {
    let events: EventSource | undefined;
    const wake = () => { void catchUpRef.current(); };
    const opened = () => { void catchUpRef.current(); void refreshRead().then(() => advanceReadRef.current()); };
    const connect = () => {
      events?.close();
      events = new EventSource(base + "/events");
      events.addEventListener("wakeup", wake);
      events.addEventListener("open", opened);
    };
    connect();
    const focus = () => { if (!contextRef.current) { void catchUpRef.current(); void refreshRead().then(() => advanceReadRef.current()); } };
    const online = () => {
      reads.current.abort();
      reads.current = new AbortController();
      connect();
      focus();
    };
    const visibility = () => { if (document.visibilityState === "visible") focus(); };
    window.addEventListener("focus", focus);
    window.addEventListener("online", online);
    document.addEventListener("visibilitychange", visibility);
    return () => { events?.close(); window.removeEventListener("focus", focus); window.removeEventListener("online", online); document.removeEventListener("visibilitychange", visibility); };
  }, [base, contextMessageId]);

  async function advanceRead() {
    if (contextRef.current || document.visibilityState === "hidden" || !document.hasFocus() || timeline.current?.querySelector(".chat-inline-form")) return;
    const eligible = new Set(messagesRef.current.filter((message) => !message.isOwn && !message.removed).map((message) => message.sequence));
    const next = Math.max(readRef.current, ...[...visibleSequences.current].filter((sequence) => eligible.has(sequence)));
    if (next <= readRef.current) return;
    try {
      const position = await api(base + "/read", chatReadPositionSchema, {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sequence: next }), signal: reads.current.signal,
      });
      if (mounted.current) {
        readRef.current = Math.max(readRef.current, position.sequence);
        setReadSequence(readRef.current);
      }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) return;
    }
  }
  advanceReadRef.current = advanceRead;

  useEffect(() => {
    if (contextMessageId || document.visibilityState === "hidden" || !document.hasFocus()) return;
    const host = timeline.current;
    if (!host || typeof IntersectionObserver === "undefined") return;
    visibleSequences.current.clear();
    const observer = new IntersectionObserver((entries) => {
      const canRead = !contextRef.current && document.visibilityState !== "hidden" && document.hasFocus() && !timeline.current?.querySelector(".chat-inline-form");
      for (const entry of entries) {
        const sequence = Number(entry.target.getAttribute("data-sequence"));
        if (!Number.isFinite(sequence)) continue;
        const usefulVisibleAmount = Math.min(64, entry.boundingClientRect.height * .6);
        if (entry.isIntersecting && entry.intersectionRect.height >= usefulVisibleAmount && canRead) visibleSequences.current.add(sequence);
        else visibleSequences.current.delete(sequence);
      }
      void advanceReadRef.current();
    }, { root: host, threshold: [0, .01, .05, .25, .6] });
    host.querySelectorAll("article[data-sequence]").forEach((node) => observer.observe(node));
    return () => { observer.disconnect(); visibleSequences.current.clear(); };
  }, [base, contextMessageId, messages]);

  async function sendRequest(request: { body: string; quoteMessageId?: string; key: string }) {
    sending.current = request;
    setOutbound({ ...request, status: "sending" });
    try {
      const created = await api(base + "/messages", chatMessageSchema, {
        method: "POST",
        headers: { "Content-Type": "application/json", "idempotency-key": request.key },
        body: JSON.stringify({ body: request.body, ...(request.quoteMessageId ? { quoteMessageId: request.quoteMessageId } : {}) }),
      });
      if (isActiveChatCommunity(community.id) && chatScopeGeneration() === scopeGeneration) {
        saveChatOutbound(key, undefined);
        saveChatReply(key, undefined);
      }
      if (!mounted.current) return;
      captureAnchor();
      setMessages((current) => {
        const next = safeMerge(current, [created]);
        messagesRef.current = next;
        return next;
      });
      sending.current = undefined;
      setOutboundState(undefined);
      setReplyState(undefined);
    } catch {
      if (isActiveChatCommunity(community.id) && chatScopeGeneration() === scopeGeneration) setOutbound({ ...request, status: "failed" });
    }
  }

  function send(event: FormEvent) {
    event.preventDefault();
    const body = draft.trim();
    if (!body || outbound) return;
    const request = sending.current?.body === body && sending.current.quoteMessageId === reply?.id
      ? sending.current
      : { body, ...(reply ? { quoteMessageId: reply.id } : {}), key: crypto.randomUUID() };
    setDraft("");
    saveChatDraft(key, "");
    void sendRequest(request);
  }

  async function loadOlder() {
    const first = messages[0];
    if (!first) return;
    setOlderPending(true);
    try {
      const page = await api(base + "/messages?" + new URLSearchParams({ beforeSequence: String(first.sequence) }).toString(), chatPageSchema, { signal: reads.current.signal });
      if (!mounted.current) return;
      const protectedPage = page.items.map((message) => known.current.get(message.id) ?? message);
      remember(page.items);
      captureAnchor();
      setMessages((current) => {
        const next = mergeMessages(protectedPage, current, quoteSources.current);
        messagesRef.current = next;
        return next;
      });
      setHasOlder(page.hasOlder);
    } catch (error) {
      if (mounted.current && !(error instanceof DOMException && error.name === "AbortError")) setCatchupError("We couldn’t load earlier messages. Try again.");
    } finally {
      if (mounted.current) setOlderPending(false);
    }
  }

  async function loadNewer() {
    const last = messages.at(-1);
    if (!last) return;
    let after = last.sequence;
    let more = true;
    try {
      while (more && mounted.current) {
        const page = await api(base + "/messages?" + new URLSearchParams({ afterSequence: String(after) }).toString(), chatPageSchema, { signal: reads.current.signal });
        const protectedPage = page.items.map((message) => known.current.get(message.id) ?? message);
        remember(page.items);
        captureAnchor();
        setMessages((current) => {
          const next = mergeMessages(current, protectedPage, quoteSources.current);
          messagesRef.current = next;
          return next;
        });
        const newest = page.items.at(-1);
        if (newest) after = newest.sequence;
        more = page.hasNewer && !!newest;
        hasNewerRef.current = more;
        setHasNewer(more);
      }
      requestAnimationFrame(() => timeline.current?.scrollTo({ top: timeline.current.scrollHeight }));
    } catch (error) {
      if (mounted.current && !(error instanceof DOMException && error.name === "AbortError")) setCatchupError("We couldn’t load newer messages. Try again.");
    }
  }

  const canPost = feed === "community" || community.membership.role === "owner";
  const title = feed === "community" ? "Community Chat" : "Announcements";
  return <section className="chat-page" data-change-cursor={cursor}>
    <Intro title="Chat">Keep up with {community.name}.</Intro>
    <nav className="chat-feeds" aria-label="Chat feeds">
      <a href={feedUrl(community.slug, "community")} onClick={clientLink(navigate)} aria-current={feed === "community" ? "page" : undefined}>Community Chat</a>
      <a href={feedUrl(community.slug, "announcements")} onClick={clientLink(navigate)} aria-current={feed === "announcements" ? "page" : undefined}>Announcements</a>
    </nav>
    <div className="chat-panel panel">
      <header className="chat-heading"><h2>{title}</h2><p className="hint">{feed === "community" ? "A shared conversation for every member." : "Updates from community owners."}</p></header>
      {contextMessageId && <aside className="chat-context" data-testid="chat-context"><p className="hint">Viewing a linked message in context.</p><a href={feedUrl(community.slug, feed)} onClick={clientLink(navigate)}>Return to chat</a></aside>}
      <div className="chat-status" data-testid="chat-status" aria-live="polite">
        {olderPending && <span>Loading earlier messages…</span>}
        {outbound?.status === "sending" && <span>Sending “{outbound.body}”…</span>}
        {catchupError && <><span className="error">{catchupError}</span> <Button variant="secondary" onClick={() => void catchUp()}>Retry catch-up</Button></>}
      </div>
      {hasOlder && <Button variant="secondary" disabled={olderPending} onClick={() => void loadOlder()}>Load earlier messages</Button>}
      <div className="chat-timeline" ref={timeline} role="feed" aria-label="Chat messages" aria-busy={olderPending} onScroll={() => {
        const node = timeline.current;
        if (node) {
          const away = node.scrollHeight - node.scrollTop - node.clientHeight > 24;
          awayRef.current = away;
          setAwayFromBottom(away);
        }
      }}>
        {messages.length ? messages.map((message) => <Fragment key={message.id}>
          {!contextMessageId && message.sequence === unreadStart.current && <p className="chat-unread-divider">New messages</p>}
          <ChatMessageRow message={message} community={community} feed={feed} canPost={canPost} navigate={navigate}
            highlighted={message.id === contextMessageId} onReply={() => setReply(message)}
            onChanged={(changed) => { captureAnchor(); setMessages((current) => {
              const next = safeMerge(current, [changed]);
              messagesRef.current = next;
              return next;
            }); }} />
        </Fragment>)
          : <div className="empty"><h3>No messages yet</h3><p className="hint">Start the conversation when you’re ready.</p></div>}
        {outbound && <article className="chat-message chat-outbound" aria-busy={outbound.status === "sending"}>
          <p className="author">{community.membership.displayName}</p><p className="reading-text">{outbound.body}</p>
          {outbound.status === "failed" && <div className="row"><p className="error">Failed to send</p><Button variant="secondary" onClick={() => void sendRequest(outbound)}>Retry</Button><Button variant="secondary" onClick={() => setOutbound(undefined)}>Discard</Button></div>}
        </article>}
      </div>
      {hasNewer && !contextMessageId && <Button className="chat-jump" data-testid="chat-jump" onClick={() => void loadNewer()}>Jump to new messages</Button>}
      {canPost && !contextMessageId && <form className="chat-composer" onSubmit={(event) => void send(event)}>
        {reply && <div className="chat-replying"><p className="hint">Replying to {reply.author?.displayName ?? "Former member"}: {reply.removed ? "Original message unavailable" : reply.body}</p><Button type="button" variant="secondary" onClick={() => setReply(undefined)}>Cancel reply</Button></div>}
        <Field as="textarea" label="Message" controlProps={{ name: "message", value: draft, onChange: (event) => setDraft(event.target.value), maxLength: 2_000, required: true }} />
        <div className="row spread"><p className="hint">Posting as {community.membership.displayName} in {community.name}</p><Button type="submit" disabled={!draft.trim() || !!outbound}>Send</Button></div>
      </form>}
    </div>
  </section>;
}
