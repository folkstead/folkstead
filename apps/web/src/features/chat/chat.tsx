import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import type { ZodType } from "zod";
import { chatChangesSchema, chatEmojiSchema, chatMeetupQuote, chatMessageSchema, chatPageSchema, chatPinsPageSchema, chatQuoteExcerptLength, chatReadPositionSchema, chatThreadQuote } from "../../../../../libs/contracts/src/chat";
import type { ChatChanges, ChatEmoji, ChatFeed, ChatMessage, ChatPage, SetChatReaction } from "../../../../../libs/contracts/src/chat";
import type { Community } from "../../../../../libs/contracts/src/community";
import type { SharedThread } from "../../../../../libs/contracts/src/conversation";
import type { SharedMeetup } from "../../../../../libs/contracts/src/meetup";
import { Button, EmptyState, Field, PageHeader, Textarea } from "../../../../../libs/ui/src/controls";
import { ApiError, api, communityPath } from "../../api";
import { openEventStream, urls } from "../../native";
import { MeetupStatus, MeetupTime } from "../meetups/meetup-time";
import { ReportMessageForm } from "./chat-reports";
import { clientLink, feedUrl } from "./chat-links";
import { ChatRail, NewMessageLink } from "./chat-rail";
import { chatUnreadChanged } from "./chat-nav-unread";
import type { RailSelection } from "./chat-rail";
import { attachmentId, attachmentTitle, chatAttachment, chatDraft, chatIncoming, chatOutbound, chatReply, chatScopeGeneration, enterChatCommunity, isActiveChatCommunity, sameAttachment, saveChatAttachment, saveChatDraft, saveChatIncoming, saveChatOutbound, saveChatReply, subscribeChatAttempt, takeChatAttachment } from "./draft-store";
import type { ChatDraftAttachment, ChatSendAttempt } from "./draft-store";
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

function attachmentQuote(message: Pick<ChatMessage, "thread">) {
  return message.thread ? chatThreadQuote : chatMeetupQuote;
}

const groupWindow = 5 * 60 * 1000;

/** True when a message continues the previous author's run: no divider, no repeated header. */
export function groupsWithPrevious(previous: ChatMessage | undefined, message: ChatMessage, unreadStart: number | null) {
  if (!previous || previous.removed || message.removed) return false;
  if (!previous.author || previous.author.id !== message.author?.id) return false;
  if (unreadStart !== null && message.sequence === unreadStart) return false;
  const gap = Date.parse(message.createdAt) - Date.parse(previous.createdAt);
  return gap >= 0 && gap <= groupWindow;
}

function newerQuote(left: ChatMessage["quote"], right: ChatMessage["quote"]) {
  if (!left) return right;
  if (!right) return left;
  return right.version > left.version ? right : left;
}

function newerMessage(left: ChatMessage | undefined, right: ChatMessage) {
  if (!left) return right;
  if (right.removed) return right;
  if (left.removed) return left;
  const text = right.version >= left.version ? right : left;
  const reactions = right.reactionRevision >= left.reactionRevision ? right : left;
  const pin = right.pinRevision >= left.pinRevision ? right : left;
  return {
    ...text,
    quote: newerQuote(left.quote, right.quote),
    meetup: (right.meetup?.version ?? 0) >= (left.meetup?.version ?? 0) ? right.meetup : left.meetup,
    thread: text.thread,
    reactions: reactions.reactions,
    reactionRevision: reactions.reactionRevision,
    pinned: pin.pinned,
    pinRevision: pin.pinRevision,
  };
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
        body: source.removed ? null : source.body?.slice(0, chatQuoteExcerptLength) ?? attachmentQuote(source),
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

const reactionLabels = {
  like: { icon: "👍", label: "Like" },
  love: { icon: "❤️", label: "Love" },
  celebrate: { icon: "🎉", label: "Celebrate" },
};

function MessageActions({ message, community, source, navigate, onReply, onChanged }: {
  message: ChatMessage;
  community: Community;
  source: ThreadSource;
  navigate: ((url: string) => void) | undefined;
  onReply: () => void;
  onChanged: (message: ChatMessage) => void;
}) {
  const [mode, setMode] = useState<"none" | "edit" | "remove" | "report">("none");
  const [body, setBody] = useState(message.body ?? "");
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [stale, setStale] = useState(false);
  const [reviewedVersion, setReviewedVersion] = useState(message.version);
  const [copyStatus, setCopyStatus] = useState("");
  const [showReactions, setShowReactions] = useState(false);
  const [reactionPending, setReactionPending] = useState(false);
  const [failedReaction, setFailedReaction] = useState<SetChatReaction>();
  const [pinPending, setPinPending] = useState(false);
  const [pinError, setPinError] = useState(false);
  const pinAttempt = useRef<{ pinned: boolean; key: string }>();
  const [heldChip, setHeldChip] = useState<{ reaction: ChatMessage["reactions"][number]; trigger: HTMLButtonElement }>();
  const reactionInFlight = useRef(false);
  const actionsTrigger = useRef<HTMLElement>(null);
  const reportTrigger = useRef<HTMLButtonElement>(null);
  const attempt = useRef<{ payload: string; key: string }>();
  const { canPost } = source;
  const canRemove = message.isOwn || (source.ownerRemoval && community.membership.role === "owner");
  const path = source.base + "/messages/" + encodeURIComponent(message.id);
  const chipDisappeared = heldChip && !message.reactions.some(({ emoji }) => emoji === heldChip.reaction.emoji);
  const visibleReactions = chipDisappeared ? [...message.reactions, heldChip.reaction] : message.reactions;

  useLayoutEffect(() => {
    if (!heldChip || reactionPending) return;
    if (chipDisappeared && document.activeElement === heldChip.trigger) actionsTrigger.current?.focus();
    setHeldChip(undefined);
  }, [heldChip, reactionPending, chipDisappeared]);

  async function react(input: SetChatReaction, trigger?: HTMLButtonElement) {
    if (reactionInFlight.current) return;
    reactionInFlight.current = true;
    setReactionPending(true);
    try {
      const next = await api(path + "/reactions", source.parse.message, {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
      });
      if (trigger === document.activeElement) actionsTrigger.current?.focus();
      setFailedReaction(undefined);
      onChanged(next);
    } catch {
      setFailedReaction(input);
    } finally {
      reactionInFlight.current = false;
      setReactionPending(false);
    }
  }

  function reactionButton(emoji: ChatEmoji, chip: boolean) {
    const reaction = (chip ? visibleReactions : message.reactions).find((item) => item.emoji === emoji);
    const { icon, label } = reactionLabels[emoji];
    const count = reaction?.count ?? 0;
    const pressed = reaction?.isOwn ?? false;
    const blocked = reactionPending || !!failedReaction || !source.canReact;
    return <Button key={emoji} type="button" variant="secondary" className="chat-reaction"
      aria-label={chip ? `${label}, ${count} ${count === 1 ? "reaction" : "reactions"}` : label}
      aria-pressed={pressed} aria-disabled={blocked}
      onClick={(event) => {
        if (blocked || reactionInFlight.current) return;
        if (chip && reaction) setHeldChip({ reaction, trigger: event.currentTarget });
        void react({ emoji, active: !pressed, operationKey: crypto.randomUUID() });
      }}>
      <span aria-hidden="true">{icon}</span> {chip ? count : label}
    </Button>;
  }

  async function copyLink() {
    setCopyStatus("");
    try {
      if (!navigator.clipboard) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(urls.share(source.messageUrl(message.id)));
      setCopyStatus("Link copied.");
    } catch {
      setCopyStatus("We couldn’t copy the link. Please try again.");
    }
  }

  async function setPin(pinned: boolean) {
    if (pinPending) return;
    setPinPending(true);
    setPinError(false);
    if (pinAttempt.current?.pinned !== pinned) pinAttempt.current = { pinned, key: crypto.randomUUID() };
    try {
      const next = await api(path + "/pin", chatMessageSchema, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pinned, operationKey: pinAttempt.current.key }),
      });
      pinAttempt.current = undefined;
      onChanged(next);
    } catch {
      setPinError(true);
    } finally {
      setPinPending(false);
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
      const next = await api(path, source.parse.message, {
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
    <div className="chat-message-footer">
    {!message.removed && visibleReactions.length > 0 && <div className="row chat-reactions" aria-label="Reactions" role="group">
      {chatEmojiSchema.options.map((emoji) => visibleReactions.some((reaction) => reaction.emoji === emoji) && reactionButton(emoji, true))}
    </div>}
    <details className="chat-actions">
      <summary ref={actionsTrigger}>
        <svg className="chat-actions-icon" viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true" focusable="false"><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg>
        <span className="chat-actions-label">Actions</span>
      </summary>
      <div className="row">
        {canPost && !message.removed && <Button variant="quiet" onClick={onReply}>Reply</Button>}
        {!message.removed && source.canReact && <Button variant="quiet" aria-expanded={showReactions} onClick={() => setShowReactions(!showReactions)}>Add reaction</Button>}
        <Button variant="quiet" onClick={() => void copyLink()}>Copy link</Button>
        {canPost && message.isOwn && !message.removed && <Button variant="quiet" onClick={() => { setBody(message.body ?? ""); setReviewedVersion(message.version); setStale(false); attempt.current = undefined; setMode("edit"); }}>Edit</Button>}
        {canRemove && !message.removed && <Button variant="danger" onClick={() => { setReviewedVersion(message.version); setStale(false); attempt.current = undefined; setMode("remove"); }}>Remove</Button>}
        {!message.isOwn && !message.removed && message.author && <Button variant="quiet" ref={reportTrigger} onClick={() => setMode("report")}>Report message</Button>}
        {source.pins && community.membership.role === "owner" && !message.removed && <Button variant="quiet" aria-disabled={pinPending} onClick={() => void setPin(!message.pinned)}>{message.pinned ? "Unpin message" : "Pin message"}</Button>}
      </div>
      {!message.removed && showReactions && <div className="row chat-reactions" aria-label="Add reaction" role="group">
        {chatEmojiSchema.options.map((emoji) => reactionButton(emoji, false))}
      </div>}
    </details>
    </div>
    {!message.removed && failedReaction && <div className="row">
      <p className="error" role="alert">We couldn’t save your reaction.</p>
      <Button variant="secondary" aria-disabled={reactionPending} onClick={(event) => void react(failedReaction, event.currentTarget)}>Retry reaction</Button>
    </div>}
    {pinError && <p className="error" role="alert">We couldn’t update the pin. Try again.</p>}
    {copyStatus && <p className={copyStatus === "Link copied." ? "hint" : "error"} role="status">{copyStatus}</p>}
    {!message.removed && mode === "edit" && <form className="chat-inline-form form-stack" data-release-editing onSubmit={(event) => { event.preventDefault(); void mutate("edit"); }}>
      <Field as="textarea" label="Edit message" error={error || undefined} controlProps={{ value: body, onChange: (event) => setBody(event.target.value), maxLength: 2_000, required: true }} />
      {stale && <Button type="button" variant="secondary" onClick={() => { setReviewedVersion(message.version); setStale(false); setError(""); attempt.current = undefined; }}>Review latest message</Button>}
      <div className="row"><Button type="submit" disabled={pending || stale}>Save changes</Button><Button type="button" variant="quiet" onClick={() => setMode("none")}>Cancel</Button></div>
    </form>}
    {!message.removed && !message.isOwn && mode === "report" && <ReportMessageForm community={community} thread={{ base: source.base, direct: source.kind === "direct", pageSchema: source.parse.page }} message={message} onChanged={onChanged}
      onLink={clientLink(navigate)} onClose={() => { setMode("none"); reportTrigger.current?.focus(); }} />}
    {!message.removed && mode === "remove" && <form className="chat-inline-form form-stack" data-release-editing={reason.trim() !== "" || pending || undefined} onSubmit={(event) => { event.preventDefault(); void mutate("remove"); }}>
      {!message.isOwn && <Field label="Reason" error={error || undefined} controlProps={{ value: reason, onChange: (event) => setReason(event.target.value), maxLength: 500, required: true }} />}
      {message.isOwn && error && <p className="error" role="alert">{error}</p>}
      {stale && <Button type="button" variant="secondary" onClick={() => { setReviewedVersion(message.version); setStale(false); setError(""); attempt.current = undefined; }}>Review latest message</Button>}
      <div className="row"><Button type="submit" variant="danger" disabled={pending || stale || (!message.isOwn && !reason.trim())}>Remove message</Button><Button type="button" variant="quiet" onClick={() => setMode("none")}>Cancel</Button></div>
    </form>}
  </>;
}

type ChatCardProps = {
  slug: string;
  navigate: ((url: string) => void) | undefined;
  id?: string | undefined;
};

function ChatMeetupCard({ meetup, slug, navigate, id }: ChatCardProps & { meetup: SharedMeetup }) {
  return <div className="chat-card" id={id}>
    <span className="chat-card-kind">Meetup</span>
    <a href={`/c/${encodeURIComponent(slug)}/meetups/${encodeURIComponent(meetup.id)}`} onClick={clientLink(navigate)}>{meetup.title}</a>
    <MeetupTime meetup={meetup} showPlanningTime={false} />
    <MeetupStatus meetup={meetup} />
  </div>;
}

function ChatThreadCard({ thread, slug, navigate, id }: ChatCardProps & { thread: SharedThread }) {
  if (!thread.available) {
    return <div className="chat-card" id={id} data-unavailable>
      <span className="chat-card-kind">Discussion</span>
      <p>This discussion is unavailable.</p>
    </div>;
  }
  return <div className="chat-card" id={id}>
    <span className="chat-card-kind">Discussion</span>
    <a href={`/c/${encodeURIComponent(slug)}/conversations/${encodeURIComponent(thread.id)}`} onClick={clientLink(navigate)}>{thread.title}</a>
  </div>;
}

function ChatAttachmentCard({ attachment, ...props }: ChatCardProps & { attachment: ChatDraftAttachment }) {
  return attachment.kind === "meetup"
    ? <ChatMeetupCard meetup={attachment.meetup} {...props} />
    : <ChatThreadCard thread={{ available: true, ...attachment.thread }} {...props} />;
}

function kindLabel(attachment: ChatDraftAttachment) {
  return attachment.kind === "meetup" ? "Meetup" : "Discussion";
}

function ChatMessageRow({ message, community, source, navigate, highlighted, grouped, onReply, onChanged }: {
  message: ChatMessage;
  community: Community;
  source: ThreadSource;
  navigate: ((url: string) => void) | undefined;
  highlighted: boolean;
  grouped: boolean;
  onReply: () => void;
  onChanged: (message: ChatMessage) => void;
}) {
  const name = message.author?.displayName ?? "Former member";
  const markers = <>{message.edited && !message.removed && <span className="meta"> · Edited</span>}{message.pinned && !message.removed && <span className="meta"> · Pinned</span>}</>;
  return <article className="chat-message" id={"message-" + message.id} data-sequence={message.sequence} data-highlighted={highlighted || undefined} data-grouped={grouped || undefined}>
    {message.quote && <blockquote className="chat-quote"><a href={source.messageUrl(message.quote.messageId)} onClick={clientLink(navigate)}>
      <p>{message.quote.unavailable ? "Original message unavailable" : message.quote.body}</p>
      {message.quote.edited && !message.quote.unavailable && <span className="meta">Edited</span>}
    </a></blockquote>}
    {grouped ? <>
      <span className="sr-only">{name}</span>
      {(message.edited || message.pinned) && !message.removed && <p className="chat-message-meta">{markers}</p>}
    </> : <p className="chat-message-meta">
      <span className="avatar" aria-hidden="true">{Array.from(name)[0]}</span>
      <span className="author">{name}</span>
      <time className="meta" dateTime={message.createdAt}>{formatTime(message.createdAt)}</time>
      {markers}
    </p>}
    {(message.removed || message.body) && <p className="reading-text">{message.removed ? "Message removed" : message.body}</p>}
    {!message.removed && message.meetup && <ChatMeetupCard meetup={message.meetup} slug={community.slug} navigate={navigate} />}
    {!message.removed && message.thread && <ChatThreadCard thread={message.thread} slug={community.slug} navigate={navigate} />}
    <MessageActions message={message} community={community} source={source} navigate={navigate} onReply={onReply} onChanged={onChanged} />
  </article>;
}

function PinnedMessages({ community, feed, navigate, refresh }: {
  community: Community; feed: ChatFeed; navigate: ((url: string) => void) | undefined; refresh: number;
}) {
  const base = chatPath(community.id, feed) + "/pins";
  const [items, setItems] = useState<ChatMessage[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [pageCursor, setPageCursor] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadedBase, setLoadedBase] = useState("");
  const [retry, setRetry] = useState(0);
  const generation = useRef(0);
  const denied = useRef(false);

  useEffect(() => {
    if (denied.current) return;
    const controller = new AbortController();
    const current = ++generation.current;
    setLoading(true);
    void api(base + (pageCursor ? "?cursor=" + encodeURIComponent(pageCursor) : ""), chatPinsPageSchema, { signal: controller.signal }).then((page) => {
      if (generation.current !== current) return;
      setItems(page.items);
      setNextCursor(page.nextCursor);
      setError(false);
      setLoadedBase(base);
      setLoading(false);
    }).catch((caught: unknown) => {
      if (generation.current === current && !(caught instanceof DOMException && caught.name === "AbortError")) {
        if (caught instanceof ApiError && (caught.status === 401 || caught.status === 403 || caught.status === 404)) { denied.current = true; setItems([]); setNextCursor(null); }
        setError(true);
        setLoading(false);
      }
    });
    return () => { controller.abort(); generation.current++; };
  }, [base, pageCursor, refresh, retry]);

  useEffect(() => {
    const focus = () => setRetry((value) => value + 1);
    window.addEventListener("focus", focus);
    return () => window.removeEventListener("focus", focus);
  }, []);

  // Nothing to show: no strip while the first load is in flight, or when the first page is empty.
  if (!error && (loadedBase !== base || (items.length === 0 && !pageCursor))) return null;
  return <div className="chat-pins-shell"><details className="chat-pins">
    <summary><svg className="chat-pin-icon" aria-hidden="true" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 17v5M9 3h6l-1 6 3 4H7l3-4z" /></svg>Pinned Messages</summary>
    <div className="chat-pins-content">
      {loadedBase !== base && !error && <p className="hint" role="status">Loading pinned messages…</p>}
      {loadedBase === base && items.length === 0 && !loading && !error && <p className="hint">No pinned messages yet.</p>}
      {loadedBase === base && items.map((item) => <div className="chat-pin" key={item.id}>
        <p className="meta"><span className="author">{item.author?.displayName ?? "Former member"}</span> · <time dateTime={item.createdAt}>{formatTime(item.createdAt)}</time></p>
        <p className="reading-text">{item.body?.slice(0, 180) ?? attachmentQuote(item)}</p>
        <a href={feedUrl(community.slug, feed, item.id)} onClick={clientLink(navigate)}>View in conversation</a>
      </div>)}
      <div className="row">{loadedBase === base && pageCursor && <Button type="button" variant="secondary" disabled={loading} onClick={() => setPageCursor(null)}>Back to newest pins</Button>}
        {loadedBase === base && nextCursor && <Button type="button" variant="secondary" disabled={loading} onClick={() => setPageCursor(nextCursor)}>Earlier pins</Button>}</div>
      {error && <div className="row"><p className="error" role="alert">We couldn’t load pinned messages.</p><Button variant="secondary" onClick={() => {
        denied.current = false;
        setRetry((value) => value + 1);
      }}>Retry pinned messages</Button></div>}
    </div>
  </details>{loadedBase === base && items[0] && <p className="chat-pin-preview">{items[0].body?.slice(0, 100) ?? attachmentQuote(items[0])}</p>}</div>;
}

// Touch keyboards have no Shift, so Enter stays a line break there and only the Send button sends.
const touchKeyboardQuery = "(hover: none), (pointer: coarse)";
const isTouchKeyboard = () => typeof window.matchMedia === "function" && window.matchMedia(touchKeyboardQuery).matches;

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
  const [draft, setDraft] = useState(() => chatDraft(key));
  const [attachment, setAttachment] = useState(() => chatAttachment(key));
  const [incoming, setIncoming] = useState(() => chatAttachment(key) ? chatIncoming(key) : undefined);
  const [announcement, setAnnouncementText] = useState("");
  // A repeated message gets an invisible suffix so assistive technology announces it again.
  const setAnnouncement = (text: string) => setAnnouncementText((previous) => previous === text ? text + "\u200b" : text);
  const [reply, setReplyState] = useState<ChatMessage | undefined>(() => chatReply(key));
  const [outbound, setOutboundState] = useState(() => chatOutbound(key));
  const [olderPending, setOlderPending] = useState(false);
  const [hasOlder, setHasOlder] = useState(initial.hasOlder);
  const [hasNewer, setHasNewer] = useState(initial.hasNewer);
  const [cursor, setCursor] = useState(initial.changeCursor);
  const [readSequence, setReadSequence] = useState(initial.readSequence);
  const [catchupError, setCatchupError] = useState("");
  const [pinRefresh, setPinRefresh] = useState(0);
  const [awayFromBottom, setAwayFromBottom] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const actionsWrap = useRef<HTMLDivElement>(null);
  const actionsButton = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  useEffect(() => {
    if (menuOpen) actionsWrap.current?.querySelector<HTMLAnchorElement>(".chat-composer-menu a")?.focus();
  }, [menuOpen]);
  const composerId = useId();
  const cardId = useId();
  const promptId = useId();
  const hintId = useId();
  const [touchKeyboard] = useState(isTouchKeyboard);
  const canSend = !((!draft.trim() && !attachment) || !!incoming || !!outbound);
  const choice = useRef<HTMLDivElement>(null);
  const focusChoice = useRef(false);
  const timeline = useRef<HTMLDivElement>(null);
  const unreadStart = useRef(initial.firstUnreadSequence);
  const mounted = useRef(true);
  const sending = useRef(false);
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
  const connectRef = useRef(source.connect);
  connectRef.current = source.connect;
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
  function attach(value: ChatDraftAttachment | undefined) {
    saveChatAttachment(key, value);
    setAttachment(value);
  }
  function decide(next: ChatDraftAttachment | undefined) {
    saveChatIncoming(key, undefined);
    setIncoming(undefined);
    if (next) attach(next);
    const kept = next ?? attachment;
    if (kept) setAnnouncement(kindLabel(kept) + " attached: " + attachmentTitle(kept) + ".");
    document.getElementById(composerId)?.focus();
  }
  function removeAttachment() {
    attach(undefined);
    setAnnouncement("Attachment removed.");
    document.getElementById(composerId)?.focus();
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
    if (!source.sharing || contextMessageId) return;
    const arrived = takeChatAttachment(community.id);
    if (!arrived) return;
    const current = chatAttachment(key);
    if (!current || sameAttachment(current, arrived)) {
      saveChatAttachment(key, arrived);
      saveChatIncoming(key, undefined);
      setAttachment(arrived);
      setIncoming(undefined);
      setAnnouncement(kindLabel(arrived) + " attached: " + attachmentTitle(arrived) + ".");
      document.getElementById(composerId)?.focus();
    } else {
      saveChatIncoming(key, arrived);
      setIncoming(arrived);
      setAnnouncement("A message can have one attachment. Choose which to keep.");
      focusChoice.current = true;
    }
  }, [community.id, composerId, contextMessageId, source.sharing, key]);
  useEffect(() => {
    if (!focusChoice.current || !incoming) return;
    focusChoice.current = false;
    choice.current?.focus();
  }, [incoming]);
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

  async function sendRequest(request: ChatSendAttempt) {
    if (sending.current) return;
    sending.current = true;
    setOutbound({ ...request, status: "sending" });
    try {
      const created = await api(base + "/messages", source.parse.message, {
        method: "POST",
        headers: { "Content-Type": "application/json", "idempotency-key": request.key },
        body: JSON.stringify({
          body: request.body,
          ...(request.quoteMessageId ? { quoteMessageId: request.quoteMessageId } : {}),
          ...(request.attachment?.kind === "meetup" ? { meetupId: request.attachment.meetup.id } : {}),
          ...(request.attachment?.kind === "thread" ? { threadId: request.attachment.thread.id } : {}),
        }),
      });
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
      if (source.onSendRefused && (refused === "DIRECT_CONVERSATION_UNAVAILABLE" || refused === "DIRECT_MESSAGES_DISABLED")) {
        // Retrying cannot help, so the words go back to the draft and the conversation says why it is closed.
        saveChatOutbound(key, undefined);
        if (mounted.current) {
          setOutboundState(undefined);
          setDraft((current) => current ? request.body + "\n" + current : request.body);
          if (request.quoteMessageId) setReplyState(chatReply(key));
        }
        source.onSendRefused(refused);
      } else if (isActiveChatCommunity(community.id) && chatScopeGeneration() === scopeGeneration) setOutbound({ ...request, status: "failed" });
    } finally {
      sending.current = false;
    }
  }

  function send(event: FormEvent) {
    event.preventDefault();
    const body = draft.trim();
    if ((!body && !attachment) || incoming || outbound || sending.current) return;
    const request = { body, ...(reply ? { quoteMessageId: reply.id } : {}),
      ...(attachment ? { attachment } : {}), key: crypto.randomUUID() };
    setDraft("");
    saveChatDraft(key, "");
    setReply(undefined);
    attach(undefined);
    void sendRequest(request);
  }

  async function loadOlder() {
    const first = messages[0];
    if (!first) return;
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
      requestAnimationFrame(() => timeline.current?.scrollTo({ top: timeline.current.scrollHeight }));
    } catch (error) {
      if (mounted.current && !(error instanceof DOMException && error.name === "AbortError")) setCatchupError("We couldn’t load newer messages. Try again.");
    }
  }

  const { canPost } = source;
  const replySource = reply && (known.current.get(reply.id) ?? reply);
  return <section className="chat-page" data-change-cursor={cursor} data-thread={source.kind}>
    <PageHeader eyebrow={community.name} title="Chat" />
    <div className="chat-workspace">
      <ChatRail community={community} active={source.active} navigate={navigate} />
      <div className="chat-panel panel">
        <header className="chat-header">{source.header({ pinRefresh })}</header>
        {contextMessageId && <aside className="chat-context" data-testid="chat-context"><p className="hint">Viewing a linked message in context.</p><a href={source.messageUrl()} onClick={clientLink(navigate)}>Return to chat</a></aside>}
        <div className="chat-timeline-frame">
        <div className="chat-status" data-testid="chat-status" aria-live="polite">
          {olderPending && <span>Loading earlier messages…</span>}
          {outbound?.status === "sending" && <span>Sending “{outbound.body || (outbound.attachment && attachmentTitle(outbound.attachment))}”…</span>}
          {catchupError && <><span className="error">{catchupError}</span><Button variant="secondary" onClick={() => void catchUp()}>Retry catch-up</Button></>}
        </div>
        <div className="chat-timeline" ref={timeline} role="feed" aria-label="Chat messages" aria-busy={olderPending} onScroll={() => {
          const node = timeline.current;
          if (node) {
            const away = node.scrollHeight - node.scrollTop - node.clientHeight > 24;
            awayRef.current = away;
            setAwayFromBottom(away);
          }
        }}>
          {hasOlder && <Button variant="quiet" disabled={olderPending} onClick={() => void loadOlder()}>Load earlier messages</Button>}
          {messages.length ? messages.map((message, index) => <Fragment key={message.id}>
            {!contextMessageId && message.sequence === unreadStart.current && <p className="chat-unread-divider">New messages</p>}
            <ChatMessageRow message={message} community={community} source={source} navigate={navigate}
              highlighted={message.id === contextMessageId} grouped={groupsWithPrevious(messages[index - 1], message, contextMessageId ? null : unreadStart.current)} onReply={() => setReply(message)}
              onChanged={(changed) => { if (!mounted.current) return; const prior = known.current.get(changed.id); if (!prior || prior.pinRevision !== changed.pinRevision || prior.version !== changed.version || prior.removed !== changed.removed) setPinRefresh((value) => value + 1); captureAnchor(); setMessages((current) => {
                const includesChanged = current.some(({ id }) => id === changed.id);
                const next = safeMerge(current, [changed]).filter(({ id }) => includesChanged || id !== changed.id);
                messagesRef.current = next;
                return next;
              }); }} />
          </Fragment>)
            : <EmptyState title="No messages yet" headingLevel={3}>Start the conversation when you’re ready.</EmptyState>}
          {outbound && <article className="chat-message chat-outbound" aria-busy={outbound.status === "sending"}>
            <p className="chat-message-meta"><span className="avatar" aria-hidden="true">{Array.from(community.membership.displayName)[0]}</span><span className="author">{community.membership.displayName}</span></p>{outbound.body && <p className="reading-text">{outbound.body}</p>}
            {outbound.attachment && <ChatAttachmentCard attachment={outbound.attachment} slug={community.slug} navigate={navigate} />}
            {outbound.status === "failed" && <div className="row"><p className="error">Failed to send</p><Button variant="secondary" onClick={() => void sendRequest(outbound)}>Retry</Button><Button variant="quiet" onClick={() => setOutbound(undefined)}>Discard</Button></div>}
          </article>}
        </div>
        </div>
        {hasNewer && !contextMessageId && <Button variant="secondary" className="chat-jump" data-testid="chat-jump" onClick={() => void loadNewer()}>Jump to new messages</Button>}
        {!canPost && !contextMessageId && source.composerNotice}
        {canPost && !contextMessageId && <form className="chat-composer" data-release-editing={Boolean(draft || attachment || incoming || outbound) || undefined} onSubmit={(event) => void send(event)}>
          {replySource && <div className="chat-replying"><p className="hint">Replying to {replySource.author?.displayName ?? "Former member"}: {replySource.removed ? "Original message unavailable" : replySource.body ?? attachmentQuote(replySource)}</p><Button type="button" variant="quiet" onClick={() => setReply(undefined)}>Cancel reply</Button></div>}
          {attachment && incoming && <div className="chat-attachment-choice" role="group" aria-labelledby={promptId} tabIndex={-1} ref={choice}>
            <p id={promptId}>A message can have one attachment. Choose which to keep.</p>
            <ul className="stack-tight">
              {[attachment, incoming].map((option) => <li key={option.kind + attachmentId(option)}>
                <Button type="button" variant="secondary" className="chat-choice" onClick={() => decide(option === incoming ? incoming : undefined)}>
                  <span className="chat-choice-action">{option.kind === "meetup" ? "Keep Meetup" : "Keep discussion"}</span>{" "}
                  <span className="chat-choice-title">{attachmentTitle(option)}</span>
                </Button>
              </li>)}
            </ul>
          </div>}
          {attachment && !incoming && <div className="chat-attachment">
            <ChatAttachmentCard id={cardId} attachment={attachment} slug={community.slug} navigate={navigate} />
            <Button type="button" variant="quiet" onClick={removeAttachment}>Remove attachment</Button></div>}
          {source.sharing && <div className="chat-composer-actions" ref={actionsWrap}
            onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setMenuOpen(false); }}
            onKeyDown={(event) => { if (event.key === "Escape" && menuOpen) { event.preventDefault(); setMenuOpen(false); actionsButton.current?.focus(); } }}>
            <Button type="button" variant="quiet" className="chat-composer-icon" ref={actionsButton} aria-label="Chat actions" title="Chat actions" aria-expanded={menuOpen} aria-controls={menuOpen ? menuId : undefined}
              onClick={() => setMenuOpen((open) => !open)}>
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" focusable="false"><path d="M12 5v14M5 12h14" /></svg>
            </Button>
            {menuOpen && <div className="chat-composer-menu" id={menuId}>
              <a href={`/c/${encodeURIComponent(community.slug)}/meetups`} onClick={(event) => { setMenuOpen(false); clientLink(navigate)(event); }}>Share a Meetup</a>
              <a href={`/c/${encodeURIComponent(community.slug)}/conversations`} onClick={(event) => { setMenuOpen(false); clientLink(navigate)(event); }}>Share a Discussion</a>
            </div>}
          </div>}
          <Textarea className="chat-composer-input" aria-label={attachment ? "Message (optional)" : "Message"} id={composerId} name="message" placeholder={source.placeholder} value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={2_000} required={!attachment} aria-describedby={attachment && !incoming ? cardId + " " + hintId : hintId}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return;
              if (event.nativeEvent.isComposing || event.keyCode === 229 || isTouchKeyboard()) return;
              event.preventDefault();
              if (canSend) event.currentTarget.form?.requestSubmit();
            }} />
          <p className="sr-only" id={hintId}>{touchKeyboard ? "Enter adds a line break. Use the Send button to send." : "Enter sends. Shift+Enter adds a line break."}</p>
          <Button type="submit" className="chat-composer-icon chat-composer-send" aria-label="Send" title="Send" disabled={!canSend} aria-describedby={incoming ? promptId : undefined}>
            <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true" focusable="false"><path d="M3.4 20.4 21 12 3.4 3.6 3.3 10.1 15 12 3.3 13.9z" /></svg>
          </Button>
          <p className="sr-only" role="status">{announcement}</p>
        </form>}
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
    ownerRemoval: true,
    placeholder: "Message as " + community.membership.displayName,
    header: ({ pinRefresh }) => <>
      <h2>{title}</h2>
      <PinnedMessages community={community} feed={feed} navigate={navigate} refresh={pinRefresh} />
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
