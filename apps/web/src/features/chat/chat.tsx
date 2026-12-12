import { Fragment, useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import type { ZodType } from "zod";
import { chatChangesSchema, chatMessageSchema, chatPageSchema, chatPhotoUploadSchema, chatReadPositionSchema } from "@folkstead/contracts/chat";
import type { ChatChanges, ChatFeed, ChatMessage, ChatPage } from "@folkstead/contracts/chat";
import type { Community } from "@folkstead/contracts/community";
import { Button, EmptyState, InlineError, PageHeader, Spinner } from "@folkstead/ui/controls";
import { ApiError, api, communityPath } from "../../api";
import { openEventStream } from "../../native";
import { ChatActionsHint } from "./chat-message";
import { clientLink, feedUrl } from "./chat-links";
import { MessageText } from "./message-text";
import { ChatRail, NewMessageLink } from "./chat-rail";
import { chatUnreadChanged } from "./chat-nav-unread";
import type { RailSelection } from "./chat-rail";
import { useChatScroll } from "./chat-scroll";
import { chatAttachment, chatOutbound, chatReply, chatScopeGeneration, enterChatCommunity, isActiveChatCommunity, releaseAttachment, saveChatDraft, saveChatOutbound, saveChatAttachment, subscribeChatAttempt } from "./draft-store";
import type { ChatDraftPhoto, ChatSendAttempt } from "./draft-store";
import { ChatAttachmentCard, ChatMessageRow, ChatNotice } from "./chat-message-row";
import { PinnedMessages } from "./chat-pins";
import { ChatComposer, photoRefusal, useComposerDraft } from "./chat-composer";
import { dayDivider, groupsWithPrevious, mergeMessages, newerMessage, useToday } from "./thread-messages";
import "./chat.css";

export function chatPath(communityId: string, feed: ChatFeed) {
  return communityPath(communityId) + "/chat/" + feed;
}

/**
 * What a timeline needs to know about the conversation it shows: where its API lives, what members may do in it,
 * and how it hears about changes. A shared feed and a direct conversation each supply one, so they share every
 * other part of the timeline, composer, and message actions.
 */
export type ThreadSource = {
  kind: "feed" | "direct";
  /** The API path that holds the thread's `/messages`, `/changes`, and `/read`. */
  base: string;
  /** Keeps drafts apart within a community and member. */
  scope: string;
  title: string;
  /** The rail entry that is current. */
  active: RailSelection;
  /** The client address of the thread, or of one message in it. */
  messageUrl: (messageId?: string) => string;
  parse: { page: ZodType<ChatPage>; message: ZodType<ChatMessage>; changes: ZodType<ChatChanges> };
  /** The member may compose: send, reply, and edit. */
  canPost: boolean;
  canReact: boolean;
  /** Pins, and the owner's pin action. */
  pins: boolean;
  /** Sharing a Meetup or Discussion into the composer. */
  sharing: boolean;
  /** Sending photos: Community Chat only, and only while the owner allows it. */
  photos: boolean;
  /** Owners can remove other members' messages. */
  ownerRemoval: boolean;
  placeholder: string;
  /** Takes the composer's place while the member cannot send. */
  composerNotice?: ReactNode;
  /** Everything inside the panel header, including its heading. */
  header: (context: { pinRefresh: number }) => ReactNode;
  /** Opens the live-update subscription and returns a function that closes it. */
  connect: (handlers: { wake: () => void; opened: () => void; failed: () => void }) => () => void;
  /** A send was refused because the conversation is no longer open to the member. */
  onSendRefused?: (code: string) => void;
};


/** The timeline, composer, and message actions for one thread, whether a shared feed or a direct conversation. */
export function ChatThread({ community, source, initial, contextMessageId, navigate }: {
  community: Community;
  source: ThreadSource;
  initial: ChatPage;
  contextMessageId: string | undefined;
  navigate?: ((url: string) => void) | undefined;
}) {
  enterChatCommunity(community.id);
  const scopeGeneration = chatScopeGeneration();
  const key = community.id + ":" + initial.viewerMembershipId + ":" + source.scope;
  const base = source.base;
  const [messages, setMessages] = useState(initial.items);
  const [outbound, setOutboundState] = useState(() => chatOutbound(key));
  const [olderPending, setOlderPending] = useState(false);
  const [hasOlder, setHasOlder] = useState(initial.hasOlder);
  const [hasNewer, setHasNewer] = useState(initial.hasNewer);
  const [cursor, setCursor] = useState(initial.changeCursor);
  const [readSequence, setReadSequence] = useState(initial.readSequence);
  const [catchupError, setCatchupError] = useState("");
  const [pinRefresh, setPinRefresh] = useState(0);
  const today = useToday();
  const unreadStart = useRef(initial.firstUnreadSequence);
  const mounted = useRef(true);
  const sending = useRef(false);
  const catching = useRef(false);
  const catchAgain = useRef(false);
  const visibleSequences = useRef(new Set<number>());
  const cursorRef = useRef(cursor);
  const hasNewerRef = useRef(hasNewer);
  const messagesRef = useRef(messages);
  const readRef = useRef(readSequence);
  const contextRef = useRef(contextMessageId);
  const reads = useRef(new AbortController());
  const catchUpRef = useRef<() => Promise<void>>(() => Promise.resolve());
  const connectRef = useRef(source.connect);
  connectRef.current = source.connect;
  const advanceReadRef = useRef<() => Promise<void>>(() => Promise.resolve());
  const quoteSources = useRef(new Map<string, ChatMessage>());
  const known = useRef(new Map(initial.items.map((message) => [message.id, message])));
  const composer = useComposerDraft(key, {
    communityId: community.id, sharing: source.sharing, contextMessageId,
    photosEnabled: source.canPost && source.photos && initial.photosEnabled === true, busy: !!outbound,
  });
  const { timeline, content, following, follow, followLatest, captureAnchor, jumpToBottom, handlers: scrollHandlers } = useChatScroll({
    messages, pending: outbound, contextMessageId, firstUnreadSequence: initial.firstUnreadSequence,
    hasNewer: () => hasNewerRef.current, loadNewer: () => loadNewer(),
  });
  cursorRef.current = cursor;
  hasNewerRef.current = hasNewer;
  messagesRef.current = messages;
  readRef.current = readSequence;
  contextRef.current = contextMessageId;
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
      composer.setReplyState(chatReply(key));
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
    // A bounded snapshot cannot account for missed changes to retained history.
    if (initial.changeCursor > cursorRef.current) void catchUpRef.current();
    readRef.current = Math.max(readRef.current, initial.readSequence);
    setReadSequence((current) => Math.max(current, initial.readSequence));
  }, [initial]);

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
    const page = await api(base + "/messages" + query, source.parse.page, { signal: reads.current.signal });
    if (!mounted.current) return;
    captureAnchor();
    remember(page.items);
    cursorRef.current = page.changeCursor;
    setCursor(page.changeCursor);
    const next = safeMerge([], page.items);
    setMessages(next);
    messagesRef.current = next;
    hasNewerRef.current = page.hasNewer;
    setHasNewer(page.hasNewer);
    setHasOlder(page.hasOlder);
    readRef.current = Math.max(readRef.current, page.readSequence);
    setReadSequence(readRef.current);
    setPinRefresh((value) => value + 1);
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
        const page = await api(base + "/changes?" + query.toString(), source.parse.changes, { signal: reads.current.signal });
        through = page.capturedCursor;
        if (!mounted.current) return;
        if (page.resetRequired) {
          await reloadWindow();
          return;
        }
        const changes = page.changes;
        if (changes.some((change) => change.kind === "pin-updated" || change.kind === "edited" || change.kind === "removed")) setPinRefresh((value) => value + 1);
        remember(changes.map((change) => change.message));
        const currentMessages = messagesRef.current;
        const loaded = new Set(currentMessages.map((message) => message.id));
        const unseen = changes.some((change) => change.kind === "created" && !loaded.has(change.message.id) && change.message.sequence > (currentMessages.at(-1)?.sequence ?? 0));
        const hadGap = hasNewerRef.current;
        if (unseen && (!follow.current || hadGap)) {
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
    let close: (() => void) | undefined;
    let pinRecheck: ReturnType<typeof setTimeout> | undefined;
    const wake = () => { void catchUpRef.current(); };
    const opened = () => { void catchUpRef.current(); void refreshRead().then(() => advanceReadRef.current()); };
    const failed = () => {
      if (!pinRecheck) pinRecheck = setTimeout(() => { pinRecheck = undefined; setPinRefresh((value) => value + 1); }, 500);
    };
    const connect = () => {
      close?.();
      close = connectRef.current({ wake, opened, failed });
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
    return () => { close?.(); if (pinRecheck) clearTimeout(pinRecheck); window.removeEventListener("focus", focus); window.removeEventListener("online", online); document.removeEventListener("visibilitychange", visibility); };
  }, [base, contextMessageId]);

  async function advanceRead() {
    if (contextRef.current || document.visibilityState === "hidden" || !document.hasFocus() || timeline.current?.querySelector(".chat-inline-form")) return;
    const eligible = new Set(messagesRef.current.filter((message) => !message.isOwn && !message.removed && !message.notice).map((message) => message.sequence));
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
      chatUnreadChanged();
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

  /** The photo goes up once, under its own key; a retry reuses the stored upload instead of sending it again. */
  async function uploadPhoto(request: ChatSendAttempt, photo: ChatDraftPhoto) {
    if (photo.uploaded) return request;
    const uploaded = await api(base + "/photos", chatPhotoUploadSchema, {
      method: "POST", headers: { "Content-Type": photo.file.type, "idempotency-key": photo.uploadKey }, body: photo.file,
    });
    const next = { ...request, attachment: { ...photo, uploaded } };
    setOutbound({ ...next, status: "sending" });
    return next;
  }

  /** The server refused the photo, so retrying cannot help: the caption and photo return to the composer with the reason. */
  function returnPhoto(request: ChatSendAttempt, photo: ChatDraftPhoto, reason: string, code: string | undefined) {
    saveChatOutbound(key, undefined);
    // A stored upload the server no longer knows is sent again from the file.
    const restored: ChatDraftPhoto = code === "CHAT_PHOTO_NOT_FOUND"
      ? { kind: "photo", file: photo.file, previewUrl: photo.previewUrl, uploadKey: crypto.randomUUID() } : photo;
    if (!mounted.current) {
      if (!chatAttachment(key)) saveChatAttachment(key, restored);
      return;
    }
    setOutboundState(undefined);
    composer.setDraft((current) => current ? request.body + "\n" + current : request.body);
    if (request.quoteMessageId && !chatReply(key)) {
      const quoted = known.current.get(request.quoteMessageId);
      if (quoted) composer.setReply(quoted);
    }
    if (chatAttachment(key)) releaseAttachment(photo);
    else composer.attach(restored);
    if (code === "CHAT_PHOTOS_DISABLED") composer.setPhotosOff(true);
    composer.setPhotoError(reason);
    composer.setAnnouncement(reason);
  }

  async function sendRequest(first: ChatSendAttempt) {
    if (sending.current) return;
    sending.current = true;
    let request = first;
    setOutbound({ ...request, status: "sending" });
    composer.setPhotoError("");
    try {
      if (request.attachment?.kind === "photo") request = await uploadPhoto(request, request.attachment);
      const created = await api(base + "/messages", source.parse.message, {
        method: "POST",
        headers: { "Content-Type": "application/json", "idempotency-key": request.key },
        body: JSON.stringify({
          body: request.body,
          ...(request.quoteMessageId ? { quoteMessageId: request.quoteMessageId } : {}),
          ...(request.attachment?.kind === "meetup" ? { meetupId: request.attachment.meetup.id } : {}),
          ...(request.attachment?.kind === "thread" ? { threadId: request.attachment.thread.id } : {}),
          ...(request.attachment?.kind === "photo" && request.attachment.uploaded ? { photoId: request.attachment.uploaded.id } : {}),
        }),
      });
      releaseAttachment(request.attachment);
      if (isActiveChatCommunity(community.id) && chatScopeGeneration() === scopeGeneration) {
        saveChatOutbound(key, undefined);
      }
      if (!mounted.current) return;
      captureAnchor();
      setMessages((current) => {
        const next = safeMerge(current, [created]);
        messagesRef.current = next;
        return next;
      });
      setOutboundState(undefined);
    } catch (caught) {
      const refused = caught instanceof ApiError ? caught.code : undefined;
      const photoReason = request.attachment?.kind === "photo" ? photoRefusal(caught) : undefined;
      if (request.attachment?.kind === "photo" && photoReason) {
        if (isActiveChatCommunity(community.id) && chatScopeGeneration() === scopeGeneration) returnPhoto(request, request.attachment, photoReason, refused);
      } else if (source.onSendRefused && (refused === "DIRECT_CONVERSATION_UNAVAILABLE" || refused === "DIRECT_MESSAGES_DISABLED")) {
        // Retrying cannot help, so the words go back to the draft and the conversation says why it is closed.
        saveChatOutbound(key, undefined);
        if (mounted.current) {
          setOutboundState(undefined);
          composer.setDraft((current) => current ? request.body + "\n" + current : request.body);
          if (request.quoteMessageId) composer.setReplyState(chatReply(key));
        }
        source.onSendRefused(refused);
      } else if (isActiveChatCommunity(community.id) && chatScopeGeneration() === scopeGeneration) setOutbound({ ...request, status: "failed" });
    } finally {
      sending.current = false;
    }
  }

  function send(event: FormEvent) {
    event.preventDefault();
    const body = composer.draft.trim();
    if ((!body && !composer.attachment) || composer.incoming || outbound || sending.current) return;
    const request = { body, ...(composer.reply ? { quoteMessageId: composer.reply.id } : {}),
      ...(composer.attachment ? { attachment: composer.attachment } : {}), key: crypto.randomUUID() };
    composer.setDraft("");
    saveChatDraft(key, "");
    composer.setReply(undefined);
    composer.attach(undefined);
    followLatest(true);
    void sendRequest(request);
  }

  async function loadOlder() {
    const first = messages[0];
    if (!first) return;
    // The reader keeps their place instead of following new messages.
    followLatest(false);
    setOlderPending(true);
    try {
      const page = await api(base + "/messages?" + new URLSearchParams({ beforeSequence: String(first.sequence) }).toString(), source.parse.page, { signal: reads.current.signal });
      if (!mounted.current) return;
      captureAnchor();
      setMessages((current) => {
        const next = safeMerge(current, page.items);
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
        const page = await api(base + "/messages?" + new URLSearchParams({ afterSequence: String(after) }).toString(), source.parse.page, { signal: reads.current.signal });
        if (!mounted.current) return;
        captureAnchor();
        setMessages((current) => {
          const next = safeMerge(current, page.items);
          messagesRef.current = next;
          return next;
        });
        const newest = page.items.at(-1);
        if (newest) after = newest.sequence;
        more = page.hasNewer && !!newest;
        hasNewerRef.current = more;
        setHasNewer(more);
      }
    } catch (error) {
      if (mounted.current && !(error instanceof DOMException && error.name === "AbortError")) setCatchupError("We couldn’t load newer messages. Try again.");
    }
  }

  const { canPost } = source;
  const { reply } = composer;
  const replySource = reply && (known.current.get(reply.id) ?? reply);
  // Notices belong to the community feed only; a removed notice disappears with no tombstone.
  const shown = messages.filter((message) => !message.notice || (source.active === "community" && !message.removed));
  const unreadBelow = shown.filter((message) => !message.isOwn && !message.removed && !message.notice && message.sequence > readSequence).length;
  return <section className="chat-page" data-change-cursor={cursor} data-thread={source.kind}>
    <PageHeader eyebrow={community.name} title="Chat" />
    <div className="chat-workspace">
      <ChatRail community={community} active={source.active} navigate={navigate} />
      <div className="chat-panel panel">
        <header className="chat-header">{source.header({ pinRefresh })}</header>
        {contextMessageId && <aside className="chat-context" data-testid="chat-context"><p className="hint">Viewing a linked message in context.</p><a href={source.messageUrl()} onClick={clientLink(navigate)}>Return to chat</a></aside>}
        <div className="chat-timeline-frame">
        <div className="chat-status" data-testid="chat-status" data-loading={!catchupError || undefined} aria-live="polite">
          {olderPending && <Spinner label="Loading earlier messages" />}
          {outbound?.status === "sending" && <Spinner label="Sending message" />}
          {catchupError && <><span className="error">{catchupError}</span><Button variant="secondary" onClick={() => void catchUp()}>Retry catch-up</Button></>}
        </div>
        <div className="chat-timeline" ref={timeline} role="feed" aria-label="Chat messages" aria-busy={olderPending} tabIndex={0} {...scrollHandlers}>
          <div className="chat-messages" ref={content}>
          {hasOlder && <Button variant="quiet" disabled={olderPending} onClick={() => void loadOlder()}>Load earlier messages</Button>}
          {shown.length ? shown.map((message, index) => {
            const label = dayDivider(shown[index - 1], message, today);
            return <Fragment key={message.id}>
              {label && <div className="chat-date-divider" role="separator" aria-label={label}>{label}</div>}
              {!contextMessageId && message.sequence === unreadStart.current && <div className="chat-unread-divider" role="separator" aria-label="New messages">New messages</div>}
              {message.notice ? <ChatNotice message={message} slug={community.slug} navigate={navigate} /> : <ChatMessageRow message={message} community={community} source={source} navigate={navigate}
                highlighted={message.id === contextMessageId} grouped={groupsWithPrevious(shown[index - 1], message, contextMessageId ? null : unreadStart.current)} onReply={() => { composer.setReply(message); document.getElementById(composer.composerId)?.focus({ preventScroll: true }); }}
                onChanged={(changed) => { if (!mounted.current) return; const prior = known.current.get(changed.id); if (!prior || prior.pinRevision !== changed.pinRevision || prior.version !== changed.version || prior.removed !== changed.removed) setPinRefresh((value) => value + 1); captureAnchor(); setMessages((current) => {
                  const includesChanged = current.some(({ id }) => id === changed.id);
                  const next = safeMerge(current, [changed]).filter(({ id }) => includesChanged || id !== changed.id);
                  messagesRef.current = next;
                  return next;
                }); }} />}
            </Fragment>;
          })
            : <EmptyState title="No messages yet" headingLevel={3}>Start the conversation when you’re ready.</EmptyState>}
          {outbound && <article className="chat-message own-message chat-outbound" aria-busy={outbound.status === "sending"}>
            <p className="chat-message-meta"><span className="avatar" aria-hidden="true">{Array.from(community.membership.displayName)[0]}</span><span className="author">{community.membership.displayName}</span></p>{outbound.body && <MessageText body={outbound.body} />}
            {outbound.attachment && <ChatAttachmentCard attachment={outbound.attachment} slug={community.slug} navigate={navigate} />}
            {outbound.status === "failed" && <div className="row"><InlineError>Failed to send</InlineError><Button variant="secondary" onClick={() => void sendRequest(outbound)}>Retry</Button><Button variant="quiet" onClick={() => { releaseAttachment(outbound.attachment); setOutbound(undefined); }}>Discard</Button></div>}
          </article>}
          </div>
        </div>
        {(!following || hasNewer) && <Button variant="secondary" className="chat-jump" data-testid="chat-jump" aria-label="Jump to bottom"
          aria-description={unreadBelow ? `${unreadBelow} new ${unreadBelow === 1 ? "message" : "messages"}` : undefined} onClick={() => void jumpToBottom()}>
          Jump to bottom{unreadBelow > 0 && <span className="chat-unread-badge" aria-hidden="true">{unreadBelow} new</span>}
        </Button>}
        </div>
        <ChatActionsHint messages={shown.some((message) => !message.notice)} />
        {!canPost && !contextMessageId && source.composerNotice}
        {canPost && !contextMessageId && <ChatComposer composer={composer} community={community} source={source} replySource={replySource} outbound={outbound} navigate={navigate} onSubmit={send} />}
      </div>
    </div>
  </section>;
}

const feedParse = { page: chatPageSchema, message: chatMessageSchema, changes: chatChangesSchema };

/** A shared feed: Community Chat, or Announcements where only owners post. */
export function ChatPageView({ community, feed, initial, contextMessageId, navigate }: {
  community: Community;
  feed: ChatFeed;
  initial: ChatPage;
  contextMessageId: string | undefined;
  navigate?: ((url: string) => void) | undefined;
}) {
  const base = chatPath(community.id, feed);
  const title = feed === "community" ? "Community Chat" : "Announcements";
  const source: ThreadSource = {
    kind: "feed",
    base,
    scope: feed,
    title,
    active: feed,
    messageUrl: (messageId) => feedUrl(community.slug, feed, messageId),
    parse: feedParse,
    canPost: feed === "community" || community.membership.role === "owner",
    canReact: true,
    pins: true,
    sharing: feed === "community",
    photos: feed === "community",
    ownerRemoval: true,
    placeholder: "Message as " + community.membership.displayName,
    header: ({ pinRefresh }) => <>
      <h2>{title}</h2>
      <PinnedMessages community={community} feed={feed} feedBase={base} navigate={navigate} refresh={pinRefresh} />
      <NewMessageLink community={community} navigate={navigate} />
      <a className="chat-search-link" href={`/c/${encodeURIComponent(community.slug)}/chat/search`} onClick={clientLink(navigate)} aria-label="Search Messages" title="Search Messages">
        <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></svg>
      </a>
    </>,
    connect: ({ wake, opened, failed }) => {
      const events = openEventStream(base + "/events");
      events.addEventListener("wakeup", wake);
      events.addEventListener("open", opened);
      events.addEventListener("error", failed);
      return () => events.close();
    },
  };
  return <ChatThread community={community} source={source} initial={initial} contextMessageId={contextMessageId} navigate={navigate} />;
}
