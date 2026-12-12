import { useRouter } from "@tanstack/react-router";
import { useContext, useEffect, useId, useRef, useState } from "react";
import type { ChatChanges, ChatMessage, ChatPage } from "../../../../../libs/contracts/src/chat";
import type { Community } from "../../../../../libs/contracts/src/community";
import {
  directChangesSchema, directConversationSchema, directMessagePageSchema, directMessageSchema,
} from "../../../../../libs/contracts/src/direct-message";
import type { DirectConversation, DirectMessage, DirectMessagePage } from "../../../../../libs/contracts/src/direct-message";
import type { MemberDirectory } from "../../../../../libs/contracts/src/members";
import { Button, ChevronIcon, EmptyState, Field, Notice, PageHeader, Skeleton, SkeletonList, Spinner } from "../../../../../libs/ui/src/controls";
import { ApiError, api, communityPath } from "../../api";
import { NoticeContext, useCreateOperation } from "../../state";
import { skeletonCount } from "../../list-memory";
import { clientLink, conversationUrl, messagesUrl } from "./chat-links";
import { ConversationLink, NewMessageLink, conversationName } from "./chat-rail";
import { ChatRail } from "./chat-rail";
import { ChatThread } from "./chat";
import type { ThreadSource } from "./chat";
import { loadDirectInbox, subscribeDirectWakeups, useDirectInbox, useLiveDirectInbox } from "./direct-inbox";

type Navigate = ((url: string) => void) | undefined;

export const directMessagesPath = (communityId: string) => communityPath(communityId) + "/direct-messages";
const conversationPath = (communityId: string, conversationId: string) => directMessagesPath(communityId) + "/" + encodeURIComponent(conversationId);

// One notice, whether the other member left or blocked the viewer, so it never reveals which.
export const cannotSendNotice = "You can’t send messages in this conversation.";
const directOffNotice = (community: Community) => "Direct messages are turned off in " + community.name + ".";
const rateLimitNotice = "You’ve started the most new conversations allowed for today. Try again tomorrow.";
const memberGoneNotice = "That member is no longer available.";

/**
 * A direct message as the shared timeline reads it: the author is the viewer or the other member, and nothing is
 * pinned or shared. "viewer" stands in for the viewer's own membership id, which only needs to differ from the other's.
 */
function toChatMessage(message: DirectMessage, community: Community, conversation: DirectConversation): ChatMessage {
  const author = message.isOwn
    ? { id: "viewer", displayName: community.membership.displayName }
    : { id: conversation.otherMember.membershipId, displayName: conversationName(conversation) };
  return {
    id: message.id, feed: "community", sequence: message.sequence, version: message.version, body: message.body,
    createdAt: message.createdAt, updatedAt: message.updatedAt, author, isOwn: message.isOwn, edited: message.edited,
    removed: message.removed, quote: message.quote, meetup: null, thread: null, reactionRevision: message.reactionRevision,
    pinned: false, pinRevision: 0, reactions: message.reactions,
  };
}

export function directPage(page: DirectMessagePage, community: Community, conversation: DirectConversation): ChatPage {
  return { ...page, items: page.items.map((message) => toChatMessage(message, community, conversation)) };
}

function directParse(community: Community, conversation: DirectConversation): ThreadSource["parse"] {
  return {
    page: directMessagePageSchema.transform((page) => directPage(page, community, conversation)),
    message: directMessageSchema.transform((message) => toChatMessage(message, community, conversation)),
    changes: directChangesSchema.transform((changes): ChatChanges => ({
      ...changes, changes: changes.changes.map((change) => ({ ...change, message: toChatMessage(change.message, community, conversation) })),
    })),
  };
}

function ConversationHeader({ community, conversation, navigate, onChanged }: {
  community: Community;
  conversation: DirectConversation;
  navigate: Navigate;
  onChanged: (conversation: DirectConversation) => void;
}) {
  const setNotice = useContext(NoticeContext);
  const name = conversationName(conversation);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const menuId = useId();
  const confirmId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const confirm = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (menuOpen) wrap.current?.querySelector<HTMLButtonElement>(".chat-dm-menu button")?.focus();
  }, [menuOpen]);
  useEffect(() => {
    if (confirming) confirm.current?.focus();
  }, [confirming]);

  async function change(request: () => Promise<DirectConversation>, notice?: string) {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setError("");
    try {
      const next = await request();
      onChanged(next);
      setConfirming(false);
      if (notice) setNotice(notice);
      void loadDirectInbox(community.id);
    } catch {
      setError("We couldn’t update this conversation. Try again.");
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  const path = conversationPath(community.id, conversation.id);
  const put = (suffix: string, method: "PUT" | "DELETE") => () => api(path + suffix, directConversationSchema, { method, headers: { "Content-Type": "application/json" } });
  function closeMenu(focus: boolean) {
    setMenuOpen(false);
    if (focus) trigger.current?.focus();
  }

  return <>
    <a className="chat-dm-back" href={messagesUrl(community.slug)} onClick={clientLink(navigate)} aria-label="Back to Direct Messages"><ChevronIcon direction="back" /></a>
    <h2>{name}</h2>
    <NewMessageLink community={community} navigate={navigate} />
    <div className="chat-dm-actions" ref={wrap}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setMenuOpen(false); }}
      onKeyDown={(event) => { if (event.key === "Escape" && menuOpen) { event.preventDefault(); closeMenu(true); } }}>
      <Button type="button" variant="quiet" className="chat-dm-actions-button" ref={trigger} aria-label="Conversation actions" title="Conversation actions"
        aria-expanded={menuOpen} aria-controls={menuOpen ? menuId : undefined} pending={pending} aria-disabled={pending} onClick={() => { if (!pending) setMenuOpen((open) => !open); }}>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true" focusable="false"><circle cx="12" cy="5" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="12" cy="19" r="1.8" /></svg>
      </Button>
      {menuOpen && <div className="chat-dm-menu" id={menuId}>
        <button type="button" disabled={pending} onClick={() => {
          closeMenu(true);
          void change(put("/mute", conversation.muted ? "DELETE" : "PUT"), conversation.muted ? "Conversation unmuted." : "Conversation muted.");
        }}>{conversation.muted ? "Unmute" : "Mute"}</button>
        <button type="button" disabled={pending} onClick={() => {
          closeMenu(false);
          if (conversation.blockedByMe) void change(put("/block", "DELETE"));
          else setConfirming(true);
        }}>{conversation.blockedByMe ? "Unblock" : "Block"}</button>
      </div>}
    </div>
    {(confirming || error) && <div className="chat-dm-header-notices">
      {confirming && <div className="chat-dm-confirm" ref={confirm} role="group" aria-labelledby={confirmId} tabIndex={-1}>
        <Notice tone="danger">
          <p id={confirmId}>Block {name}? Neither of you will be able to send messages here. {name} won’t be told. Their posts in Community Chat and Announcements stay visible.</p>
          <div className="row">
            <Button type="button" variant="danger" pending={pending} onClick={() => void change(put("/block", "PUT"))}>Block</Button>
            <Button type="button" variant="quiet" disabled={pending} onClick={() => { setConfirming(false); trigger.current?.focus(); }}>Cancel</Button>
          </div>
        </Notice>
      </div>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>}
  </>;
}

function ComposerNotice({ community, conversation, onChanged }: {
  community: Community;
  conversation: DirectConversation;
  onChanged: (conversation: DirectConversation) => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const name = conversationName(conversation);
  async function unblock() {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      onChanged(await api(conversationPath(community.id, conversation.id) + "/block", directConversationSchema, { method: "DELETE" }));
      void loadDirectInbox(community.id);
    } catch {
      setError("We couldn’t unblock. Try again.");
    } finally {
      setPending(false);
    }
  }
  if (conversation.blockedByMe) {
    return <Notice className="chat-dm-notice" role="status" aria-busy={pending}>
      <p>You blocked {name}.</p>
      <div className="row"><Button type="button" variant="secondary" pending={pending} onClick={() => void unblock()}>Unblock</Button></div>
      {error && <p className="error" role="alert">{error}</p>}
    </Notice>;
  }
  return <Notice className="chat-dm-notice" role="status">
    <p>{conversation.sendBlockedReason === "disabled" ? directOffNotice(community) : cannotSendNotice}</p>
  </Notice>;
}

/** One conversation: the shared timeline and composer, with its own header actions and the notices that replace the composer. */
export function DirectConversationPage({ community, initial, contextMessageId, navigate }: {
  community: Community;
  initial: { conversation: DirectConversation; page: ChatPage };
  contextMessageId: string | undefined;
  navigate: Navigate;
}) {
  const router = useRouter();
  useLiveDirectInbox(community.id);
  const [conversation, setConversation] = useState(initial.conversation);
  const path = conversationPath(community.id, initial.conversation.id);
  const latest = useRef(conversation);
  latest.current = conversation;
  useEffect(() => setConversation(initial.conversation), [initial.conversation]);

  async function refreshHeader() {
    try {
      setConversation(await api(path, directConversationSchema, { cache: "no-store" }));
    } catch (error) {
      // Leaving the community, or the conversation going away, ends access: show the standard unavailable page.
      if (error instanceof ApiError && (error.status === 401 || error.status === 403 || error.status === 404)) void router.invalidate();
    }
  }
  const refreshRef = useRef(refreshHeader);
  refreshRef.current = refreshHeader;

  const name = conversationName(conversation);
  const canSend = conversation.canSend;
  const source: ThreadSource = {
    kind: "direct",
    base: path,
    scope: "direct:" + conversation.id,
    title: name,
    active: { conversationId: conversation.id },
    messageUrl: (messageId) => conversationUrl(community.slug, conversation.id, messageId),
    parse: directParse(community, conversation),
    canPost: canSend,
    canReact: canSend,
    pins: false,
    sharing: false,
    ownerRemoval: false,
    placeholder: "Message " + name,
    composerNotice: <ComposerNotice community={community} conversation={conversation} onChanged={setConversation} />,
    header: () => <ConversationHeader community={community} conversation={conversation} navigate={navigate} onChanged={setConversation} />,
    connect: ({ wake, opened }) => subscribeDirectWakeups(community.id, (event) => {
      if (event === "open") {
        opened();
        void refreshRef.current();
      } else if (event.conversationId === null || event.conversationId === initial.conversation.id) {
        wake();
        void refreshRef.current();
      }
    }),
    onSendRefused: () => { void refreshRef.current(); },
  };
  return <ChatThread community={community} source={source} initial={initial.page} contextMessageId={contextMessageId} navigate={navigate} />;
}

/** The conversation list: the phone's Messages tab, and on desktop an empty panel beside the rail's list. */
export function DirectMessagesPage({ community, navigate }: { community: Community; navigate: Navigate }) {
  useLiveDirectInbox(community.id);
  const inbox = useDirectInbox(community.id);
  return <section className="chat-page" data-thread="direct-list">
    <PageHeader eyebrow={community.name} title="Chat" />
    <div className="chat-workspace">
      <ChatRail community={community} active="messages" navigate={navigate} />
      <div className="chat-panel panel">
        <header className="chat-header">
          <h2>Direct Messages</h2>
          <NewMessageLink community={community} navigate={navigate} phone />
        </header>
        <div className="chat-dm-list" aria-busy={inbox.status === "loading"}>
          {inbox.status === "error" && <div className="row">
            <p className="error" role="alert">We couldn’t load your direct messages.</p>
            <Button variant="secondary" onClick={() => void loadDirectInbox(community.id)}>Try again</Button>
          </div>}
          {inbox.status === "loading" && <SkeletonList label="Loading conversations" count={skeletonCount("direct-conversations", community.id)} className="chat-dm-items">
            {(row) => <a className="chat-dm-link" aria-hidden="true"><span className="chat-dm-name"><Skeleton shape="inline" width={row % 2 ? "40%" : "55%"} /></span></a>}
          </SkeletonList>}
          {inbox.status === "ready" && inbox.items.length > 0 && <ul className="chat-dm-items" aria-label="Conversations">
            {inbox.items.map((conversation) => <li key={conversation.id}><ConversationLink community={community} conversation={conversation} current={false} navigate={navigate} /></li>)}
          </ul>}
          {inbox.status === "ready" && inbox.items.length === 0 && <p className="hint">{inbox.enabled ? "No conversations yet. Use New message to start one." : directOffNotice(community)}</p>}
          {inbox.status === "ready" && !inbox.enabled && inbox.items.length > 0 && <p className="hint">{directOffNotice(community)}</p>}
        </div>
        <div className="chat-dm-choose">
          <EmptyState title="Choose a conversation or start a new one." headingLevel={3} />
        </div>
      </div>
    </div>
  </section>;
}

/** Opens, or starts, the conversation with a member and goes to it. Shared by the picker and the profile page. */
export function useOpenConversation(community: Community, navigate: Navigate) {
  const router = useRouter();
  const operation = useCreateOperation();
  const [pending, setPending] = useState<string>();
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  async function open(memberId: string) {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(memberId);
    setError("");
    const path = directMessagesPath(community.id);
    try {
      const conversation = await api(path, directConversationSchema, operation.request({ memberId }, "POST", path));
      operation.complete();
      void loadDirectInbox(community.id);
      const to = conversationUrl(community.slug, conversation.id);
      if (navigate) navigate(to);
      else void router.navigate({ to });
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 429) {
        operation.complete();
        setError(rateLimitNotice);
      } else if (caught instanceof ApiError && caught.code === "MEMBER_NOT_FOUND") {
        operation.complete();
        setError(memberGoneNotice);
        void router.invalidate();
      } else if (caught instanceof ApiError && caught.code === "DIRECT_MESSAGES_DISABLED") {
        operation.complete();
        setError(directOffNotice(community));
        void loadDirectInbox(community.id);
      } else {
        setError("We couldn’t open that conversation. Try again.");
      }
    } finally {
      inFlight.current = false;
      setPending(undefined);
    }
  }
  return { open, pending, error };
}

/** Pick a member to message: a filter, then one button per active member other than the viewer. */
export function NewMessagePage({ community, directory, navigate }: { community: Community; directory: MemberDirectory; navigate: Navigate }) {
  useLiveDirectInbox(community.id);
  const inbox = useDirectInbox(community.id);
  const opener = useOpenConversation(community, navigate);
  const [filter, setFilter] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const others = directory.members.filter((member) => member.membershipId !== directory.viewerMembershipId);
  const term = filter.trim().toLocaleLowerCase();
  const shown = term ? others.filter((member) => member.displayName.toLocaleLowerCase().includes(term)) : others;
  const off = inbox.status === "ready" && !inbox.enabled;
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);
  return <section className="chat-page" data-thread="direct-new">
    <PageHeader eyebrow={community.name} title="Chat" />
    <div className="chat-workspace">
      <ChatRail community={community} active="messages" navigate={navigate} />
      <div className="chat-panel panel">
        <header className="chat-header">
          <a className="chat-dm-back" href={messagesUrl(community.slug)} onClick={clientLink(navigate)} aria-label="Back to Direct Messages"><ChevronIcon direction="back" /></a>
          <h2 ref={heading} tabIndex={-1}>New Message</h2>
        </header>
        <div className="chat-dm-picker" aria-busy={opener.pending !== undefined}>
          {off ? <Notice className="chat-dm-notice" role="status"><p>{directOffNotice(community)}</p></Notice> : <>
            <Field label="Find a member" controlProps={{ value: filter, onChange: (event) => setFilter(event.target.value), autoComplete: "off", maxLength: 100 }} />
            {opener.error && <p className="error" role="alert">{opener.error}</p>}
            {others.length === 0
              ? <p className="hint">You’re the only member so far.</p>
              : shown.length === 0
                ? <p className="hint" role="status">No members match “{filter.trim()}”.</p>
                : <ul className="chat-dm-items" aria-label="Members">
                  {shown.map((member) => <li key={member.membershipId}>
                    <button type="button" className="chat-dm-pick" aria-disabled={opener.pending !== undefined} onClick={() => { if (opener.pending === undefined) void opener.open(member.membershipId); }}>
                      <span className="avatar" aria-hidden="true">{Array.from(member.displayName.trim())[0] ?? "?"}</span>
                      <span className="chat-dm-name">{member.displayName}</span>
                      <span className="chat-dm-pending">{opener.pending === member.membershipId && <Spinner label="Opening conversation" />}</span>
                    </button>
                  </li>)}
                </ul>}
          </>}
        </div>
      </div>
    </div>
  </section>;
}

/** The Message action on another member's profile. It stays out of the way while direct messages are off or unknown. */
export function MessageMemberAction({ community, membershipId, navigate }: { community: Community; membershipId: string; navigate: Navigate }) {
  const inbox = useDirectInbox(community.id);
  const opener = useOpenConversation(community, navigate);
  useEffect(() => {
    if (inbox.status === "idle") void loadDirectInbox(community.id);
  }, [community.id, inbox.status]);
  if (inbox.status !== "ready" || !inbox.enabled) return null;
  return <div className="chat-dm-profile-action">
    <Button type="button" variant="secondary" pending={opener.pending !== undefined} aria-disabled={opener.pending !== undefined}
      onClick={() => { if (opener.pending === undefined) void opener.open(membershipId); }}>Message</Button>
    {opener.error && <p className="error" role="alert">{opener.error}</p>}
  </div>;
}
