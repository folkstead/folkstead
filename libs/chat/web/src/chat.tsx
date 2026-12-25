import { Fragment, useContext, useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import type { ZodType } from "zod";
import { chatChangesSchema, chatMessageSchema, chatPageSchema, chatPhotosOffCode, chatPhotoUploadSchema } from "@folkstead/contracts/chat";
import type { ChatChanges, ChatFeed, ChatMessage, ChatPage } from "@folkstead/contracts/chat";
import type { CreateChatPoll } from "@folkstead/contracts/chat-poll";
import { hasAdminPermission } from "@folkstead/contracts/community";
import type { Community } from "@folkstead/contracts/community";
import { Avatar, Button, ChevronIcon, EmptyState, InlineError, PageHeader, Spinner, UnreadCount } from "@folkstead/ui/controls";
import { Icon } from "@folkstead/ui/icons";
import { usePhone } from "@folkstead/ui/media-query";
import type { PageAction, PageAncestor } from "@folkstead/ui/page-title";
import { api, ApiError, communityPath, formatFullTime, formatNearDay, localZone, NoticeContext, openEventStream, useNow } from "#platform/web";
import { clientLink, feedUrl } from "./chat-links";
import { ChatCommunityScope, chatAttachment, chatOutbound, chatReply, chatScopeGeneration, isActiveChatCommunity, MessageText, photoRefusal, releaseAttachment, saveChatAttachment, saveChatDraft, saveChatOutbound, subscribeChatAttempt } from "#messaging/web";
import { ChatRail, NewMessageLink, shownCount } from "./chat-rail";
import type { RailSelection } from "./chat-rail";
import { useChatScroll } from "./chat-scroll";
import type { ChatDraftPhoto, ChatSendAttempt } from "#messaging/web";
import { ChatAttachmentCard, ChatMessageRow, ChatNotice } from "./chat-message-row";
import { PinnedMessages } from "./chat-pins";
import { ChatComposer, useComposerDraft } from "./chat-composer";
import { groupsWithPrevious, startsDay } from "./thread-messages";
import { useThreadSync } from "./use-thread-sync";
import type { ThreadSyncLinks } from "./use-thread-sync";
import { useReadPosition } from "./use-read-position";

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
  /** The latest message is at the top, each one a post card. Otherwise it is at the bottom, in bubbles. */
  newestFirst: boolean;
  /** The rail entry that is current. */
  active: RailSelection;
  /** The client address of the thread, or of one message in it. */
  messageUrl: (messageId?: string) => string;
  parse: { page: ZodType<ChatPage>; message: ZodType<ChatMessage>; changes: ZodType<ChatChanges> };
  /** Brings a loaded message up to date, when it is drawn, with what the thread has learned since. */
  present?: (message: ChatMessage) => ChatMessage;
  /** The member may compose: send, reply, and edit. */
  canPost: boolean;
  canReact: boolean;
  /** Pins, and the owner's pin action. */
  pins: boolean;
  /** Sharing a Meetup or Discussion into the composer. */
  sharing: boolean;
  /** Photos can be sent here at all. Whether this viewer may add one now (an owner switch, the role) comes from the page's `photosEnabled`. */
  photos: boolean;
  /** Community moderators can remove other members' messages. */
  moderation: boolean;
  placeholder: string;
  /** Takes the composer's place while the member cannot send. */
  composerNotice?: ReactNode;
  /** Gives the thread its own title, way back and actions in the phone's bar, in place of the feed tabs. */
  detail?: { ancestors: readonly PageAncestor[]; actions: readonly PageAction[] } | undefined;
  /** Icon actions in the phone's place bar, above the feed tabs. */
  placeActions?: readonly PageAction[] | undefined;
  /** Everything inside the panel header, including its heading. */
  header: (context: { pinRefresh: number }) => ReactNode;
  /** Opens the live-update subscription and returns a function that closes it. */
  connect: (handlers: { wake: () => void; opened: () => void; failed: () => void }) => () => void;
  /** A send was refused because the conversation is no longer open to the member. */
  onSendRefused?: (code: string) => void;
};

const whoPosts = "Owners, and admins they choose, post here. Everyone can react.";

/** A day above its first message, in near time, with the whole date as its title. */
function DayChip({ at }: { at: string }) {
  const now = useNow();
  const zone = localZone();
  const day = formatNearDay(at, zone, now);
  return <div className="chat-day" role="separator" aria-label={day} title={formatFullTime(at, zone)}>{day}</div>;
}

type ChatThreadProps = {
  community: Community;
  source: ThreadSource;
  initial: ChatPage;
  contextMessageId: string | undefined;
  navigate?: ((url: string) => void) | undefined;
};

/** The timeline, composer, and message actions for a shared feed or a direct conversation. */
export function ChatThread(props: ChatThreadProps) {
  return <ChatCommunityScope communityId={props.community.id}><ScopedChatThread {...props} /></ChatCommunityScope>;
}

function ScopedChatThread({ community, source, initial, contextMessageId, navigate }: ChatThreadProps) {
  const scopeGeneration = chatScopeGeneration();
  const key = community.id + ":" + initial.viewerMembershipId + ":" + source.scope;
  const base = source.base;
  const [outbound, setOutboundState] = useState(() => chatOutbound(key));
  const unreadStart = useRef(initial.firstUnreadSequence);
  // The unread dots hold from opening to leaving, while the read position itself moves on.
  const openedAt = useRef(initial.readSequence);
  const { newestFirst } = source;
  const sending = useRef(false);
  const setNotice = useContext(NoticeContext);
  const links = useRef<ThreadSyncLinks>();
  const composer = useComposerDraft(key, {
    communityId: community.id, sharing: source.sharing, contextMessageId,
    photosEnabled: source.canPost && source.photos && initial.photosEnabled === true, busy: !!outbound,
  });
  const sync = useThreadSync({ source, initial, contextMessageId, links });
  const { messages, hasOlder, hasNewer, olderPending, newerPending, cursor, catchupError, pinRefresh, mounted, known } = sync;
  const { timeline, content, following, followLatest, captureAnchor, jumpToLatest, visibleMessageId, handlers: scrollHandlers } = useChatScroll({
    newestFirst, messages, pending: outbound, contextMessageId, firstUnreadSequence: initial.firstUnreadSequence,
    hasNewer: sync.hasNewerNow, loadNewer: () => sync.loadNewer(),
  });
  const read = useReadPosition({
    base, initial, contextMessageId, messages, currentMessages: sync.currentMessages, timeline, mounted, reads: sync.reads,
  });
  links.current = {
    captureAnchor, followLatest, visibleMessageId, timeline: () => timeline.current,
    raiseRead: read.raiseRead, refreshRead: read.refreshRead, advanceRead: read.advanceRead,
  };
  function setOutbound(value: ReturnType<typeof chatOutbound>) {
    saveChatOutbound(key, value);
    if (mounted.current) {
      captureAnchor();
      setOutboundState(value);
    }
  }

  useEffect(() => subscribeChatAttempt(key, () => {
    if (mounted.current) {
      setOutboundState(chatOutbound(key));
      composer.setReplyState(chatReply(key));
    }
  }), [key]);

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
    if (code === chatPhotosOffCode) composer.turnPhotosOff();
    composer.setPhotoError(reason);
    composer.setAnnouncement(reason);
  }

  /** Puts a photo that was not sent back in the composer, or frees it when the composer already holds another attachment. */
  function restorePhoto(photo: ChatDraftPhoto) {
    if (chatAttachment(key)) releaseAttachment(photo);
    else if (mounted.current) composer.attach(photo);
    else saveChatAttachment(key, photo);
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
      sync.addSent(created);
      setOutboundState(undefined);
    } catch (caught) {
      const refused = caught instanceof ApiError ? caught.code : undefined;
      const photoReason = request.attachment?.kind === "photo" ? photoRefusal(caught, source.kind === "direct" ? "direct" : "chat") : undefined;
      if (request.attachment?.kind === "photo" && photoReason) {
        if (isActiveChatCommunity(community.id) && chatScopeGeneration() === scopeGeneration) returnPhoto(request, request.attachment, photoReason, refused);
      } else if (source.onSendRefused && refused === "DIRECT_CONVERSATION_UNAVAILABLE") {
        // Retrying cannot help, so the words and any photo go back to the draft and the conversation says why it is closed.
        saveChatOutbound(key, undefined);
        if (mounted.current) {
          setOutboundState(undefined);
          composer.setDraft((current) => current ? request.body + "\n" + current : request.body);
          if (request.quoteMessageId) composer.setReplyState(chatReply(key));
        }
        if (request.attachment?.kind === "photo") restorePhoto(request.attachment);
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

  async function createPoll(poll: CreateChatPoll, request: (body: object) => RequestInit) {
    const reply = composer.reply;
    const created = await api(base + "/messages", source.parse.message, request({
      poll, ...(reply ? { quoteMessageId: reply.id } : {}),
    }));
    if (!mounted.current) return;
    if (composer.attachment) composer.removeAttachment();
    if (reply) composer.setReply(undefined);
    followLatest(true);
    sync.addSent(created);
    setNotice("Poll created.");
  }
  const { canPost } = source;
  const { reply } = composer;
  const present = source.present ?? ((message: ChatMessage) => message);
  const replySource = reply && present(known.current.get(reply.id) ?? reply);
  // Notices belong to the community feed only; a removed notice disappears with no tombstone.
  const shown = messages.filter((message) => !message.notice || (source.active === "community" && !message.removed)).map(present);
  const unreadAhead = shown.filter((message) => !message.isOwn && !message.removed && !message.notice && message.sequence > read.readSequence).length;
  const unreadPost = (message: ChatMessage) => newestFirst && !message.isOwn && !message.removed && message.sequence > openedAt.current;
  // The first post below the unread ones.
  const earlier = newestFirst && shown.some(unreadPost) ? shown.findLast((message) => message.sequence <= openedAt.current)?.id : undefined;
  const pending = outbound && <article className={"chat-message chat-outbound " + (newestFirst ? "chat-post" : "own-message")} data-last aria-busy={outbound.status === "sending"}>
    {newestFirst
      ? <header className="chat-post-head"><Avatar name={community.membership.displayName} /><div><span className="author">{community.membership.displayName}</span></div></header>
      : <span className="sr-only">{community.membership.displayName}</span>}
    <div className="chat-message-body">
      {(outbound.body || outbound.attachment?.kind === "photo") && <div className="chat-bubble">
        {outbound.attachment?.kind === "photo" && <ChatAttachmentCard attachment={outbound.attachment} slug={community.slug} navigate={navigate} />}
        {outbound.body && <MessageText body={outbound.body} />}
      </div>}
      {outbound.attachment && outbound.attachment.kind !== "photo" && <ChatAttachmentCard attachment={outbound.attachment} slug={community.slug} navigate={navigate} />}
    </div>
    {outbound.status === "failed" && <div className="row"><InlineError>Failed to send</InlineError><Button variant="secondary" onClick={() => void sendRequest(outbound)}>Retry</Button><Button variant="quiet" onClick={() => { releaseAttachment(outbound.attachment); setOutbound(undefined); }}>Discard</Button></div>}
  </article>;
  const row = (message: ChatMessage, place: { grouped: boolean; last: boolean }) => <ChatMessageRow message={message} community={community} source={source} navigate={navigate}
    onRefresh={() => { void sync.catchUp(); }}
    highlighted={message.id === contextMessageId} {...place} post={newestFirst} unread={unreadPost(message)} onReply={() => { composer.setReply(message); document.getElementById(composer.composerId)?.focus({ preventScroll: true }); }}
    onChanged={(changed) => { if (!mounted.current) return; const prior = known.current.get(changed.id); if (!prior || prior.pinRevision !== changed.pinRevision || prior.version !== changed.version || prior.removed !== changed.removed) sync.refreshPins(); sync.updateMessages((current) => {
      const includesChanged = current.some(({ id }) => id === changed.id);
      return sync.safeMerge(current, [changed]).filter(({ id }) => includesChanged || id !== changed.id);
    }); }} />;
  const loadOlder = hasOlder && <Button variant="quiet" disabled={olderPending} onClick={() => void sync.loadOlder()}>{newestFirst ? "Load earlier announcements" : "Load earlier messages"}</Button>;
  return <section className="chat-page" data-change-cursor={cursor} data-thread={source.kind}>
    <PageHeader eyebrow={community.name} title={source.detail ? source.title : "Chat"} ancestors={source.detail?.ancestors} actions={source.detail?.actions} placeActions={source.placeActions} />
    <div className="chat-workspace">
      <ChatRail community={community} active={source.active} navigate={navigate} />
      <div className="chat-panel panel">
        <header className="chat-header">{source.header({ pinRefresh })}</header>
        {contextMessageId && <aside className="chat-context" data-testid="chat-context"><p className="hint">Viewing a linked message in context.</p><a href={source.messageUrl()} onClick={clientLink(navigate)}>Return to chat</a></aside>}
        <div className="chat-timeline-frame">
        <div className="chat-status" data-testid="chat-status" data-loading={!catchupError || undefined} aria-live="polite">
          {olderPending && <Spinner label={newestFirst ? "Loading earlier announcements" : "Loading earlier messages"} />}
          {newerPending && <Spinner label="Loading newer announcements" />}
          {outbound?.status === "sending" && <Spinner label="Sending message" />}
          {catchupError && <><span className="error">{catchupError}</span><Button variant="secondary" onClick={() => void sync.catchUp()}>Retry catch-up</Button></>}
        </div>
        <div className="chat-timeline" ref={timeline} role="feed" aria-label="Chat messages" aria-busy={olderPending || newerPending} tabIndex={0} {...scrollHandlers}>
          <div className="chat-messages" ref={content}>
          {newestFirst ? <>
            {hasNewer && <Button variant="quiet" disabled={newerPending} onClick={() => void sync.loadNewer("one")}>Load newer announcements</Button>}
            {pending}
            {shown.length ? [...shown].reverse().map((message) => <Fragment key={message.id}>
              {message.id === earlier && <div className="chat-unread-divider" role="separator" aria-label="Earlier">Earlier</div>}
              {row(message, { grouped: false, last: true })}
            </Fragment>) : !pending && <EmptyState title="No announcements yet" headingLevel={3}>{canPost ? "Post the first one when you’re ready." : whoPosts}</EmptyState>}
            {loadOlder}
            {shown.length > 0 && !canPost && <p className="hint chat-foot">{whoPosts}</p>}
          </> : <>
            {loadOlder}
            {shown.length ? shown.map((message, index) => {
              const previous = shown[index - 1];
              const next = shown[index + 1];
              const unreadAt = contextMessageId ? null : unreadStart.current;
              return <Fragment key={message.id}>
                {startsDay(previous, message) && <DayChip at={message.createdAt} />}
                {message.sequence === unreadAt && <div className="chat-unread-divider" role="separator" aria-label="New messages">New</div>}
                {message.notice && message.notice.kind !== "celebration" ? <ChatNotice message={message} slug={community.slug} navigate={navigate} />
                  : row(message, { grouped: groupsWithPrevious(previous, message, unreadAt), last: !next || !groupsWithPrevious(message, next, unreadAt) })}
              </Fragment>;
            })
              : <EmptyState title="No messages yet" headingLevel={3}>Start the conversation when you’re ready.</EmptyState>}
            {pending}
          </>}
          </div>
        </div>
        {(!following || hasNewer) && <Button variant="secondary" className="chat-jump" data-up={newestFirst || undefined} data-testid="chat-jump" aria-label={newestFirst ? "Jump to newest" : "Jump to bottom"}
          aria-description={unreadAhead ? `${unreadAhead} new ${unreadAhead === 1 ? "message" : "messages"}` : undefined} onClick={() => void jumpToLatest()}>
          <ChevronIcon />{unreadAhead > 0 && <UnreadCount>{shownCount(unreadAhead)}</UnreadCount>}
        </Button>}
        </div>
        {!canPost && !contextMessageId && source.composerNotice}
        {canPost && !contextMessageId && <ChatComposer composer={composer} community={community} source={source} replySource={replySource} outbound={outbound} navigate={navigate} onSubmit={send} onCreatePoll={createPoll} />}
      </div>
    </div>
  </section>;
}

const feedParse = { page: chatPageSchema, message: chatMessageSchema, changes: chatChangesSchema };

/** A shared feed: Community Chat, or Announcements with delegated posting. */
export function ChatPageView({ community, feed, initial, contextMessageId, navigate }: {
  community: Community;
  feed: ChatFeed;
  initial: ChatPage;
  contextMessageId: string | undefined;
  navigate?: ((url: string) => void) | undefined;
}) {
  const base = chatPath(community.id, feed);
  const title = feed === "community" ? "Community Chat" : "Announcements";
  const searchUrl = `/c/${encodeURIComponent(community.slug)}/chat/search`;
  const phone = usePhone();
  const source: ThreadSource = {
    kind: "feed",
    base,
    scope: feed,
    title,
    newestFirst: feed === "announcements",
    active: feed,
    messageUrl: (messageId) => feedUrl(community.slug, feed, messageId),
    parse: feedParse,
    canPost: feed === "community" || hasAdminPermission(community.membership, "announcements"),
    canReact: true,
    pins: true,
    sharing: feed === "community",
    photos: true,
    moderation: true,
    placeholder: "Message as " + community.membership.displayName,
    placeActions: phone ? [{ label: "Search Messages", icon: "search", link: <a href={searchUrl} onClick={clientLink(navigate)} /> }] : undefined,
    header: ({ pinRefresh }) => <>
      <h2>{title}</h2>
      <PinnedMessages community={community} feed={feed} feedBase={base} navigate={navigate} refresh={pinRefresh} />
      <NewMessageLink community={community} navigate={navigate} />
      {!phone && <a className="chat-search-link" href={searchUrl} onClick={clientLink(navigate)} aria-label="Search Messages" title="Search Messages"><Icon name="search" /></a>}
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
