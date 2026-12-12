import { Fragment, useEffect, useId, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import type { ZodType } from "zod";
import { chatChangesSchema, chatMeetupQuote, chatMessageSchema, chatPageSchema, chatPhotoHourlyLimit, chatPhotoMaxBytes, chatPhotoQuote, chatPhotoUploadSchema, chatPinsPageSchema, chatQuoteExcerptLength, chatReadPositionSchema, chatThreadQuote } from "@folkstead/contracts/chat";
import type { ChatChanges, ChatFeed, ChatMessage, ChatPage } from "@folkstead/contracts/chat";
import type { Community } from "@folkstead/contracts/community";
import type { SharedThread } from "@folkstead/contracts/conversation";
import type { SharedMeetup } from "@folkstead/contracts/meetup";
import { Button, EmptyState, PageHeader, Spinner, Textarea } from "@folkstead/ui/controls";
import { ApiError, api, communityPath } from "../../api";
import { accessDenied, useLoad } from "../../state";
import { openEventStream, urls } from "../../native";
import { MeetupStatus, MeetupTime } from "../meetups/meetup-time";
import { messageExcerpt } from "@folkstead/contracts/message-markdown";
import { ChatActionsHint, MessageBubble } from "./chat-message";
import { ChatPhoto } from "./chat-photo";
import { ReportMessageForm } from "./chat-reports";
import { SenderCard } from "./sender-card";
import { clientLink, feedUrl } from "./chat-links";
import { MessageText } from "./message-text";
import { useMentionSuggestions } from "./mention-suggestions";
import { ChatRail, NewMessageLink } from "./chat-rail";
import { chatUnreadChanged } from "./chat-nav-unread";
import type { RailSelection } from "./chat-rail";
import { useChatScroll } from "./chat-scroll";
import { attachmentId, attachmentTitle, chatAttachment, chatDraft, chatIncoming, chatOutbound, chatReply, chatScopeGeneration, enterChatCommunity, isActiveChatCommunity, releaseAttachment, sameAttachment, saveChatAttachment, saveChatDraft, saveChatIncoming, saveChatOutbound, saveChatReply, subscribeChatAttempt, takeChatAttachment } from "./draft-store";
import type { ChatDraftAttachment, ChatDraftPhoto, ChatSendAttempt } from "./draft-store";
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

function attachmentQuote(message: Pick<ChatMessage, "thread" | "photo">) {
  return message.photo ? chatPhotoQuote : message.thread ? chatThreadQuote : chatMeetupQuote;
}

const photoTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const photoTooLarge = "This photo is too large. Choose one under 8 MB.";
const notAPhoto = "This file is not a photo. Choose a JPEG, PNG, or WebP image.";

/** What to tell the member when the server refuses their photo; undefined when retrying could still help. */
function photoRefusal(error: unknown) {
  if (!(error instanceof ApiError)) return undefined;
  if (error.status === 413 || error.code === "CHAT_PHOTO_TOO_LARGE") return photoTooLarge;
  if (error.status === 429) return `You can send ${chatPhotoHourlyLimit} photos an hour. Try again later.`;
  if (error.code === "INVALID_CHAT_PHOTO") return "We couldn’t use this photo. Choose a JPEG, PNG, or WebP image.";
  if (error.code === "CHAT_PHOTOS_DISABLED") return "Photos are turned off in this community.";
  if (error.code === "CHAT_PHOTO_NOT_FOUND") return "We couldn’t send this photo. Add it again.";
  return undefined;
}

function attachedAnnouncement(attachment: ChatDraftAttachment) {
  return attachment.kind === "photo" ? "Photo attached." : kindLabel(attachment) + " attached: " + attachmentTitle(attachment) + ".";
}

const groupWindow = 5 * 60 * 1000;

function sameDay(left: Date, right: Date) {
  return left.toDateString() === right.toDateString();
}

/** The date divider that opens a message's local day, or an empty string when it continues the previous day. */
export function dayDivider(previous: ChatMessage | undefined, message: ChatMessage, now: Date) {
  const day = new Date(message.createdAt);
  if (previous && sameDay(new Date(previous.createdAt), day)) return "";
  if (sameDay(day, now)) return "Today";
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(day, yesterday)) return "Yesterday";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "long" }).format(day);
}

/** The current day, refreshed at the next local midnight so Today and Yesterday never go stale. */
export function useToday() {
  const [today, setToday] = useState(() => new Date());
  useEffect(() => {
    const next = new Date(today);
    next.setHours(24, 0, 0, 0);
    const timer = setTimeout(() => setToday(new Date()), Math.max(next.getTime() - Date.now(), 0) + 50);
    return () => clearTimeout(timer);
  }, [today]);
  return today;
}

/** True when a message continues the previous author's run: no divider, no repeated header. */
export function groupsWithPrevious(previous: ChatMessage | undefined, message: ChatMessage, unreadStart: number | null) {
  if (!previous || previous.removed || message.removed || previous.notice || message.notice) return false;
  if (!previous.author || previous.author.id !== message.author?.id) return false;
  if (unreadStart !== null && message.sequence === unreadStart) return false;
  if (!sameDay(new Date(previous.createdAt), new Date(message.createdAt))) return false;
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
        body: source.removed ? null : source.body === null ? attachmentQuote(source) : messageExcerpt(source.body, chatQuoteExcerptLength),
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

type ChatCardProps = {
  slug: string;
  navigate: ((url: string) => void) | undefined;
  id?: string | undefined;
};

function ChatMeetupCard({ meetup, slug, navigate, id }: ChatCardProps & { meetup: SharedMeetup }) {
  return <div className="chat-card" id={id}>
    <span className="chat-card-kind">Meetup</span>
    <a href={`/c/${encodeURIComponent(slug)}/meetups/${encodeURIComponent(meetup.id)}`} onClick={clientLink(navigate)}>{meetup.title}</a>
    <MeetupTime meetup={meetup} />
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
  if (attachment.kind === "photo") {
    const stored = attachment.uploaded;
    return <div className="chat-photo chat-photo-pending" style={stored ? { aspectRatio: stored.width + " / " + stored.height } : undefined}>
      {attachment.previewUrl && <img src={attachment.previewUrl} alt="Photo" />}
    </div>;
  }
  return attachment.kind === "meetup"
    ? <ChatMeetupCard meetup={attachment.meetup} {...props} />
    : <ChatThreadCard thread={{ available: true, ...attachment.thread }} {...props} />;
}

function kindLabel(attachment: ChatDraftAttachment) {
  return attachment.kind === "meetup" ? "Meetup" : attachment.kind === "thread" ? "Discussion" : "Photo";
}

/** An activity notice: a small centered pill in the feed's order, with no actions, reactions, or read tracking. */
function ChatNotice({ message, slug, navigate }: { message: ChatMessage; slug: string; navigate: ((url: string) => void) | undefined }) {
  const { notice } = message;
  if (!notice) return null;
  const name = message.author?.displayName ?? "A member";
  return <p className="chat-join-notice" id={"message-" + message.id} data-notice={notice.kind}>
    {notice.kind === "member-joined"
      ? <>{name} joined the community.</>
      : <>{name} is attending <a href={`/c/${encodeURIComponent(slug)}/meetups/${encodeURIComponent(notice.meetup.id)}`} onClick={clientLink(navigate)}>{notice.meetup.title}</a>!</>}
  </p>;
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
  const owner = community.membership.role === "owner";
  const quotation = message.quote && <blockquote className="chat-quote"><a href={source.messageUrl(message.quote.messageId)} onClick={clientLink(navigate)}>
    <p>{message.quote.unavailable ? "Original message unavailable" : message.quote.body}</p>
    {message.quote.edited && !message.quote.unavailable && <span className="meta">Edited</span>}
  </a></blockquote>;
  return <MessageBubble message={message} messagePath={source.base + "/messages/" + encodeURIComponent(message.id)}
    parseMessage={source.parse.message} shareLink={urls.share(source.messageUrl(message.id))} fallbackText={attachmentQuote(message)}
    canPost={source.canPost} canReact={source.canReact} canPin={source.pins && owner} canRemove={message.isOwn || (source.ownerRemoval && owner)}
    report={!message.isOwn && message.author
      ? (close) => <ReportMessageForm community={community} thread={{ base: source.base, direct: source.kind === "direct", pageSchema: source.parse.page }} message={message} onChanged={onChanged} onLink={clientLink(navigate)} onClose={close} />
      : undefined}
    mentions={source.kind === "feed" ? { communityId: community.id, everyone: owner } : undefined}
    highlighted={highlighted} grouped={grouped} onReply={onReply} onChanged={onChanged}>
    {grouped && quotation}
    {grouped ? <>
      <span className="sr-only">{name}</span>
      {(message.edited || message.pinned) && !message.removed && <p className="chat-message-meta">{markers}</p>}
    </> : <p className="chat-message-meta">
      {message.author && !message.isOwn
        ? <SenderCard community={community.id} slug={community.slug} membershipId={message.author.id} name={name} navigate={navigate} />
        : <>
          <span className="avatar" aria-hidden="true">{Array.from(name)[0]}</span>
          <span className="author">{name}</span>
        </>}
      {markers}
    </p>}
    {!grouped && quotation}
    {!message.removed && message.photo && <ChatPhoto message={message} photo={message.photo} messagePath={source.base + "/messages/" + encodeURIComponent(message.id)} name={name} />}
    {message.removed ? <p className="reading-text">Message removed</p> : message.body && <MessageText body={message.body} mentions={message.mentions} />}
    {!message.removed && message.meetup && <ChatMeetupCard meetup={message.meetup} slug={community.slug} navigate={navigate} />}
    {!message.removed && message.thread && <ChatThreadCard thread={message.thread} slug={community.slug} navigate={navigate} />}
  </MessageBubble>;
}

function PinnedMessages({ community, feed, navigate, refresh }: {
  community: Community; feed: ChatFeed; navigate: ((url: string) => void) | undefined; refresh: number;
}) {
  const base = chatPath(community.id, feed) + "/pins";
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
        <p className="meta"><span className="author">{item.author?.displayName ?? "Former member"}</span> · <time dateTime={item.createdAt}>{formatTime(item.createdAt)}</time></p>
        <p className="reading-text">{item.body === null ? attachmentQuote(item) : messageExcerpt(item.body, 180)}</p>
        <a href={feedUrl(community.slug, feed, item.id)} onClick={clientLink(navigate)}>View in conversation</a>
      </div>)}
      <div className="row">{loaded && pageCursor && <Button type="button" variant="secondary" disabled={loading} onClick={() => setPageCursor(null)}>Back to newest pins</Button>}
        {loaded && nextCursor && <Button type="button" variant="secondary" disabled={loading} onClick={() => setPageCursor(nextCursor)}>Earlier pins</Button>}</div>
      {error && <div className="row"><p className="error" role="alert">We couldn’t load pinned messages.</p><Button variant="secondary" onClick={() => {
        setDenied(false);
        reload();
      }}>Retry pinned messages</Button></div>}
    </div>
  </details>{loaded && items[0] && <p className="chat-pin-preview">{items[0].body === null ? attachmentQuote(items[0]) : messageExcerpt(items[0].body, 100)}</p>}</div>;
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
  const [menuOpen, setMenuOpen] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const [photosOff, setPhotosOff] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const actionsWrap = useRef<HTMLDivElement>(null);
  const actionsButton = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  useEffect(() => {
    if (menuOpen) actionsWrap.current?.querySelector<HTMLElement>(".chat-composer-menu a, .chat-composer-menu button")?.focus();
  }, [menuOpen]);
  const composerId = useId();
  const today = useToday();
  const cardId = useId();
  const promptId = useId();
  const hintId = useId();
  const [touchKeyboard] = useState(isTouchKeyboard);
  const canSend = !((!draft.trim() && !attachment) || !!incoming || !!outbound);
  // Mentions belong to the shared feeds; a direct conversation has none. Only the owner may mention everyone.
  const mention = useMentionSuggestions({
    communityId: community.id, everyone: community.membership.role === "owner", enabled: source.kind === "feed",
    value: draft, maxLength: 2_000, onValueChange: setDraft,
  });
  const choice = useRef<HTMLDivElement>(null);
  const focusChoice = useRef(false);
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
  const { timeline, content, following, follow, followLatest, captureAnchor, jumpToBottom, handlers: scrollHandlers } = useChatScroll({
    messages, pending: outbound, contextMessageId, firstUnreadSequence: initial.firstUnreadSequence,
    hasNewer: () => hasNewerRef.current, loadNewer: () => loadNewer(),
  });
  cursorRef.current = cursor;
  hasNewerRef.current = hasNewer;
  messagesRef.current = messages;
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
    releaseAttachment(next ? attachment : incoming);
    if (kept) setAnnouncement(attachedAnnouncement(kept));
    document.getElementById(composerId)?.focus();
  }
  function removeAttachment() {
    releaseAttachment(attachment);
    setPhotoError("");
    attach(undefined);
    setAnnouncement(attachment?.kind === "photo" ? "Photo removed." : "Attachment removed.");
    document.getElementById(composerId)?.focus();
  }
  const photosAllowed = source.canPost && source.photos && initial.photosEnabled === true && !photosOff;
  function addPhoto(file: File | undefined) {
    if (!file || !photosAllowed || outbound) return;
    if (!photoTypes.has(file.type)) return setPhotoError(notAPhoto);
    if (file.size > chatPhotoMaxBytes) return setPhotoError(photoTooLarge);
    setPhotoError("");
    const photo: ChatDraftPhoto = {
      kind: "photo", file, uploadKey: crypto.randomUUID(),
      previewUrl: typeof URL.createObjectURL === "function" ? URL.createObjectURL(file) : undefined,
    };
    if (attachment && attachment.kind !== "photo") {
      releaseAttachment(incoming);
      saveChatIncoming(key, photo);
      setIncoming(photo);
      setAnnouncement("A message can have one attachment. Choose which to keep.");
      focusChoice.current = true;
      return;
    }
    releaseAttachment(attachment);
    attach(photo);
    setAnnouncement(attachedAnnouncement(photo));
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
      setAnnouncement(attachedAnnouncement(arrived));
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
    setDraft((current) => current ? request.body + "\n" + current : request.body);
    if (request.quoteMessageId && !chatReply(key)) {
      const quoted = known.current.get(request.quoteMessageId);
      if (quoted) setReply(quoted);
    }
    if (chatAttachment(key)) releaseAttachment(photo);
    else attach(restored);
    if (code === "CHAT_PHOTOS_DISABLED") setPhotosOff(true);
    setPhotoError(reason);
    setAnnouncement(reason);
  }

  async function sendRequest(first: ChatSendAttempt) {
    if (sending.current) return;
    sending.current = true;
    let request = first;
    setOutbound({ ...request, status: "sending" });
    setPhotoError("");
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
                highlighted={message.id === contextMessageId} grouped={groupsWithPrevious(shown[index - 1], message, contextMessageId ? null : unreadStart.current)} onReply={() => { setReply(message); document.getElementById(composerId)?.focus({ preventScroll: true }); }}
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
            {outbound.status === "failed" && <div className="row"><p className="error">Failed to send</p><Button variant="secondary" onClick={() => void sendRequest(outbound)}>Retry</Button><Button variant="quiet" onClick={() => { releaseAttachment(outbound.attachment); setOutbound(undefined); }}>Discard</Button></div>}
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
        {canPost && !contextMessageId && <form className="chat-composer" data-release-editing={Boolean(draft || attachment || incoming || outbound) || undefined} onSubmit={(event) => void send(event)}
          onDragOver={(event) => { if (photosAllowed && event.dataTransfer.types.includes("Files")) event.preventDefault(); }}
          onDrop={(event) => {
            if (!photosAllowed) return;
            event.preventDefault();
            addPhoto(Array.from(event.dataTransfer.files).find((file) => file.type.startsWith("image/")) ?? event.dataTransfer.files[0]);
          }}>
          {replySource && <div className="chat-replying"><p className="hint">Replying to {replySource.author?.displayName ?? "Former member"}: {replySource.removed ? "Original message unavailable" : replySource.body === null ? attachmentQuote(replySource) : messageExcerpt(replySource.body, chatQuoteExcerptLength)}</p><Button type="button" variant="quiet" onClick={() => setReply(undefined)}>Cancel reply</Button></div>}
          {attachment && incoming && <div className="chat-attachment-choice" role="group" aria-labelledby={promptId} tabIndex={-1} ref={choice}>
            <p id={promptId}>A message can have one attachment. Choose which to keep.</p>
            <ul className="stack-tight">
              {[attachment, incoming].map((option) => <li key={option.kind + attachmentId(option)}>
                <Button type="button" variant="secondary" className="chat-choice" onClick={() => decide(option === incoming ? incoming : undefined)}>
                  <span className="chat-choice-action">{option.kind === "meetup" ? "Keep Meetup" : option.kind === "thread" ? "Keep discussion" : "Keep photo"}</span>{" "}
                  <span className="chat-choice-title">{attachmentTitle(option)}</span>
                </Button>
              </li>)}
            </ul>
          </div>}
          {attachment?.kind === "photo" && !incoming && <div className="chat-photo-draft">
            <span className="chat-photo-thumb">{attachment.previewUrl && <img src={attachment.previewUrl} alt="" />}</span>
            <span className="chat-photo-draft-info" id={cardId}><span className="chat-card-kind">Photo</span>Ready to send</span>
            <Button type="button" variant="quiet" onClick={removeAttachment}>Remove photo</Button>
          </div>}
          {attachment && attachment.kind !== "photo" && !incoming && <div className="chat-attachment">
            <ChatAttachmentCard id={cardId} attachment={attachment} slug={community.slug} navigate={navigate} />
            <Button type="button" variant="quiet" onClick={removeAttachment}>Remove attachment</Button></div>}
          {photoError && <p className="error" role="alert">{photoError}</p>}
          {source.sharing && <div className="chat-composer-actions" ref={actionsWrap}
            onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setMenuOpen(false); }}
            onKeyDown={(event) => { if (event.key === "Escape" && menuOpen) { event.preventDefault(); setMenuOpen(false); actionsButton.current?.focus(); } }}>
            <Button type="button" variant="quiet" className="chat-composer-icon" ref={actionsButton} aria-label="Chat actions" title="Chat actions" aria-expanded={menuOpen} aria-controls={menuOpen ? menuId : undefined}
              onClick={() => setMenuOpen((open) => !open)}>
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" focusable="false"><path d="M12 5v14M5 12h14" /></svg>
            </Button>
            {menuOpen && <div className="chat-composer-menu" id={menuId}>
              {photosAllowed && <button type="button" onClick={() => { setMenuOpen(false); fileInput.current?.click(); }}>Add a photo</button>}
              <a href={`/c/${encodeURIComponent(community.slug)}/meetups`} onClick={(event) => { setMenuOpen(false); clientLink(navigate)(event); }}>Share a Meetup</a>
              <a href={`/c/${encodeURIComponent(community.slug)}/conversations`} onClick={(event) => { setMenuOpen(false); clientLink(navigate)(event); }}>Share a Discussion</a>
            </div>}
          </div>}
          {photosAllowed && <input ref={fileInput} type="file" accept="image/*" hidden tabIndex={-1} onChange={(event) => {
            addPhoto(event.currentTarget.files?.[0]);
            event.currentTarget.value = "";
          }} />}
          <Textarea className="chat-composer-input" aria-label={attachment ? "Message (optional)" : "Message"} id={composerId} name="message" placeholder={attachment?.kind === "photo" ? "Add a caption (optional)" : source.placeholder} value={draft} {...mention.inputProps}
            onPaste={(event) => {
              const pasted = photosAllowed ? Array.from(event.clipboardData.files).find((file) => file.type.startsWith("image/")) : undefined;
              if (!pasted) return;
              event.preventDefault();
              addPhoto(pasted);
            }} maxLength={2_000} required={!attachment} aria-describedby={attachment && !incoming ? cardId + " " + hintId : hintId}
            onKeyDown={(event) => {
              if (mention.handleKeyDown(event)) return;
              if (event.key !== "Enter" || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return;
              if (event.nativeEvent.isComposing || event.keyCode === 229 || isTouchKeyboard()) return;
              event.preventDefault();
              if (canSend) event.currentTarget.form?.requestSubmit();
            }} />
          {mention.list}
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
    photos: feed === "community",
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
