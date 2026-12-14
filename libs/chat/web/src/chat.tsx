import { Fragment, useContext, useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import type { ZodType } from "zod";
import { chatChangesSchema, chatMessageSchema, chatPageSchema, chatPhotosOffCode, chatPhotoUploadSchema } from "@folkstead/contracts/chat";
import type { ChatChanges, ChatFeed, ChatMessage, ChatPage } from "@folkstead/contracts/chat";
import type { CreateChatPoll } from "@folkstead/contracts/chat-poll";
import { hasAdminPermission } from "@folkstead/contracts/community";
import type { Community } from "@folkstead/contracts/community";
import { Button, EmptyState, InlineError, PageHeader, Spinner } from "@folkstead/ui/controls";
import { api, ApiError, communityPath, NoticeContext, openEventStream } from "#platform/web";
import { ChatActionsHint } from "./chat-message";
import { clientLink, feedUrl } from "./chat-links";
import { ChatCommunityScope, chatAttachment, chatOutbound, chatReply, chatScopeGeneration, isActiveChatCommunity, MessageText, photoRefusal, releaseAttachment, saveChatAttachment, saveChatDraft, saveChatOutbound, subscribeChatAttempt } from "#messaging/web";
import { ChatRail, NewMessageLink } from "./chat-rail";
import type { RailSelection } from "./chat-rail";
import { useChatScroll } from "./chat-scroll";
import type { ChatDraftPhoto, ChatSendAttempt } from "#messaging/web";
import { ChatAttachmentCard, ChatMessageRow, ChatNotice } from "./chat-message-row";
import { PinnedMessages } from "./chat-pins";
import { ChatComposer, useComposerDraft } from "./chat-composer";
import { dayDivider, groupsWithPrevious, useToday } from "./thread-messages";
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
  /** Photos can be sent here at all. Whether this viewer may add one now (an owner switch, the role) comes from the page's `photosEnabled`. */
  photos: boolean;
  /** Community moderators can remove other members' messages. */
  moderation: boolean;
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
  const today = useToday();
  const unreadStart = useRef(initial.firstUnreadSequence);
  const sending = useRef(false);
  const setNotice = useContext(NoticeContext);
  const links = useRef<ThreadSyncLinks>();
  const composer = useComposerDraft(key, {
    communityId: community.id, sharing: source.sharing, contextMessageId,
    photosEnabled: source.canPost && source.photos && initial.photosEnabled === true, busy: !!outbound,
  });
  const sync = useThreadSync({ source, initial, contextMessageId, links });
  const { messages, hasOlder, hasNewer, olderPending, cursor, catchupError, pinRefresh, mounted, known } = sync;
  const { timeline, content, following, follow, followLatest, captureAnchor, jumpToBottom, handlers: scrollHandlers } = useChatScroll({
    messages, pending: outbound, contextMessageId, firstUnreadSequence: initial.firstUnreadSequence,
    hasNewer: sync.hasNewerNow, loadNewer: () => sync.loadNewer(),
  });
  const read = useReadPosition({
    base, initial, contextMessageId, messages, currentMessages: sync.currentMessages, timeline, mounted, reads: sync.reads,
  });
  links.current = {
    captureAnchor, following: () => follow.current, followLatest, timeline: () => timeline.current,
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
      sync.updateMessages((current) => sync.safeMerge(current, [created]));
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
    sync.updateMessages((current) => sync.safeMerge(current, [created]));
    setNotice("Poll created.");
  }
  const { canPost } = source;
  const { reply } = composer;
  const replySource = reply && (known.current.get(reply.id) ?? reply);
  // Notices belong to the community feed only; a removed notice disappears with no tombstone.
  const shown = messages.filter((message) => !message.notice || (source.active === "community" && !message.removed));
  const unreadBelow = shown.filter((message) => !message.isOwn && !message.removed && !message.notice && message.sequence > read.readSequence).length;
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
          {catchupError && <><span className="error">{catchupError}</span><Button variant="secondary" onClick={() => void sync.catchUp()}>Retry catch-up</Button></>}
        </div>
        <div className="chat-timeline" ref={timeline} role="feed" aria-label="Chat messages" aria-busy={olderPending} tabIndex={0} {...scrollHandlers}>
          <div className="chat-messages" ref={content}>
          {hasOlder && <Button variant="quiet" disabled={olderPending} onClick={() => void sync.loadOlder()}>Load earlier messages</Button>}
          {shown.length ? shown.map((message, index) => {
            const label = dayDivider(shown[index - 1], message, today);
            return <Fragment key={message.id}>
              {label && <div className="caption chat-date-divider" role="separator" aria-label={label}>{label}</div>}
              {!contextMessageId && message.sequence === unreadStart.current && <div className="caption chat-unread-divider" role="separator" aria-label="New messages">New messages</div>}
              {message.notice && message.notice.kind !== "celebration" ? <ChatNotice message={message} slug={community.slug} navigate={navigate} /> : <ChatMessageRow message={message} community={community} source={source} navigate={navigate}
                highlighted={message.id === contextMessageId} grouped={groupsWithPrevious(shown[index - 1], message, contextMessageId ? null : unreadStart.current)} onReply={() => { composer.setReply(message); document.getElementById(composer.composerId)?.focus({ preventScroll: true }); }}
                onChanged={(changed) => { if (!mounted.current) return; const prior = known.current.get(changed.id); if (!prior || prior.pinRevision !== changed.pinRevision || prior.version !== changed.version || prior.removed !== changed.removed) sync.refreshPins(); sync.updateMessages((current) => {
                  const includesChanged = current.some(({ id }) => id === changed.id);
                  return sync.safeMerge(current, [changed]).filter(({ id }) => includesChanged || id !== changed.id);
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
          Jump to bottom{unreadBelow > 0 && <span className="caption chat-unread-badge" aria-hidden="true">{unreadBelow} new</span>}
        </Button>}
        </div>
        <ChatActionsHint messages={shown.some((message) => !message.notice)} />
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
  const source: ThreadSource = {
    kind: "feed",
    base,
    scope: feed,
    title,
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
