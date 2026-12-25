import { useRouter, useRouterState } from "@tanstack/react-router";
import { useContext, useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { ChatChanges, ChatMessage, ChatPage } from "@folkstead/contracts/chat";
import type { Community } from "@folkstead/contracts/community";
import { hasFeature } from "@folkstead/contracts/features";
import {
  directChangesSchema, directConversationSchema, directMessagePageSchema, directMessageSchema,
} from "#direct-messages/contracts";
import type { DirectConversation, DirectMessage, DirectMessagePage } from "#direct-messages/contracts";
import type { MemberDirectory } from "#members/contracts";
import { Avatar, Button, EmptyState, Field, InlineError, Notice, PageHeader, Skeleton, SkeletonList, Spinner } from "@folkstead/ui/controls";
import { Icon } from "@folkstead/ui/icons";
import { usePhone } from "@folkstead/ui/media-query";
import type { PageAction, PageAncestor } from "@folkstead/ui/page-title";
import { accessDenied, api, ApiError, communityPath, NoticeContext, skeletonCount, useCreateOperation } from "#platform/web";
import { clientLink, conversationUrl, messagesUrl, newMessageUrl } from "./chat-links";
import { ConversationRow, NewMessageLink, conversationName, useCanMessage } from "./chat-rail";
import { ChatRail } from "./chat-rail";
import { ChatThread } from "./chat";
import type { ThreadSource } from "./chat";
import { loadDirectInbox, retryDirectInbox, subscribeDirectWakeups, useDirectInbox, useLiveDirectInbox } from "./direct-inbox";

type Navigate = ((url: string) => void) | undefined;

declare module "@tanstack/react-router" {
  interface HistoryState {
    /** Connects the empty Messages action to its picker and the focus on return. */
    emptyMessagesOrigin?: { communityId: string; stage: "picker" | "return" };
  }
}

export const directMessagesPath = (communityId: string) => communityPath(communityId) + "/direct-messages";
const conversationPath = (communityId: string, conversationId: string) => directMessagesPath(communityId) + "/" + encodeURIComponent(conversationId);

// One notice, whether the other member left or blocked the viewer, so it never reveals which.
export const cannotSendNotice = "You can’t send messages in this conversation.";
const rateLimitNotice = "You’ve started the most new conversations allowed for today. Try again tomorrow.";
const memberGoneNotice = "That member is no longer available.";

/** The author of the other member's messages, as the conversation describes them. */
function otherAuthor({ otherMember }: DirectConversation, displayName: string): ChatMessage["author"] {
  return { id: otherMember.membershipId, displayName, photoVersion: otherMember.photoVersion };
}

/**
 * A direct message as the shared timeline reads it: the author is the viewer or the other member, and nothing is
 * pinned or shared. "viewer" stands in for the viewer's own membership id, which only needs to differ from the other's.
 */
function toChatMessage(message: DirectMessage, community: Community, conversation: DirectConversation): ChatMessage {
  const author = message.isOwn
    ? { id: "viewer", displayName: community.membership.displayName }
    : otherAuthor(conversation, conversationName(conversation));
  return {
    id: message.id, feed: "community", sequence: message.sequence, version: message.version, body: message.body,
    createdAt: message.createdAt, updatedAt: message.updatedAt, author, isOwn: message.isOwn, edited: message.edited,
    removed: message.removed, quote: message.quote, meetup: null, thread: null, photo: message.photo, ...(message.photoHidden ? { photoHidden: true as const } : {}), reactionRevision: message.reactionRevision,
    pinned: false, pinRevision: 0, reactions: message.reactions, mentions: [], mentionsYou: false, poll: message.poll,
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

/** The nearest parent of a conversation and of New Message. Phones show it in the bar. */
function messagesAncestor(community: Community, navigate: Navigate): PageAncestor {
  return { label: "Messages", link: <a href={messagesUrl(community.slug)} onClick={clientLink(navigate)} /> };
}

/** Mute and block, as actions for the phone's bar or the panel's menu, and what they say back. */
function useConversationActions(community: Community, conversation: DirectConversation, onChanged: (conversation: DirectConversation) => void) {
  const setNotice = useContext(NoticeContext);
  const name = conversationName(conversation);
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const confirmId = useId();
  const menuButton = useRef<HTMLButtonElement | null>(null);
  const confirm = useRef<HTMLDivElement>(null);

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
  const actions = [
    {
      label: conversation.muted ? "Unmute" : "Mute", icon: conversation.muted ? "bell" : "bell-off", pending, controlRef: menuButton,
      onSelect: () => void change(put("/mute", conversation.muted ? "DELETE" : "PUT"), conversation.muted ? "Conversation unmuted." : "Conversation muted."),
    },
    {
      label: conversation.blockedByMe ? "Unblock" : "Block", icon: "block", pending, controlRef: menuButton,
      onSelect: () => {
        if (conversation.blockedByMe) void change(put("/block", "DELETE"));
        else setConfirming(true);
      },
    },
  ] satisfies PageAction[];
  const notices = (confirming || error) && <div className="chat-dm-header-notices">
    {confirming && <div className="chat-dm-confirm" ref={confirm} role="group" aria-labelledby={confirmId} tabIndex={-1}>
      <Notice tone="danger">
        <p id={confirmId}>Block {name}? Neither of you will be able to send messages here. {name} won’t be told. Their posts in Community Chat and Announcements stay visible.</p>
        <div className="row">
          <Button type="button" variant="danger" pending={pending} onClick={() => void change(put("/block", "PUT"))}>Block</Button>
          <Button type="button" variant="quiet" disabled={pending} onClick={() => { setConfirming(false); menuButton.current?.focus(); }}>Cancel</Button>
        </div>
      </Notice>
    </div>}
    <InlineError>{error}</InlineError>
  </div>;
  return { actions, notices, pending, menuButton };
}

/** Wider screens: the other member's name and the conversation's menu, in the panel header. */
function ConversationHeader({ community, name, controls: { actions, notices, pending, menuButton }, navigate }: {
  community: Community;
  name: string;
  controls: ReturnType<typeof useConversationActions>;
  navigate: Navigate;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuId = useId();
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (menuOpen) wrap.current?.querySelector<HTMLButtonElement>(".chat-dm-menu button")?.focus();
  }, [menuOpen]);
  function closeMenu() {
    setMenuOpen(false);
    menuButton.current?.focus();
  }
  return <>
    <h2>{name}</h2>
    <NewMessageLink community={community} navigate={navigate} />
    <div className="chat-dm-actions" ref={wrap}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setMenuOpen(false); }}
      onKeyDown={(event) => { if (event.key === "Escape" && menuOpen) { event.preventDefault(); closeMenu(); } }}>
      <Button type="button" variant="quiet" className="chat-dm-actions-button" ref={menuButton} aria-label="More actions" title="More actions"
        aria-expanded={menuOpen} aria-controls={menuOpen ? menuId : undefined} pending={pending} aria-disabled={pending} onClick={() => { if (!pending) setMenuOpen((open) => !open); }}>
        <Icon name="more" />
      </Button>
      {menuOpen && <div className="chat-dm-menu" id={menuId}>
        {actions.map(({ label, onSelect }) => <button key={label} type="button" disabled={pending} onClick={() => { closeMenu(); onSelect(); }}>{label}</button>)}
      </div>}
    </div>
    {notices}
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
    return <Notice label="Blocked" className="chat-dm-notice" role="status" aria-busy={pending}>
      <p>You blocked {name}.</p>
      <div className="row"><Button type="button" variant="secondary" pending={pending} onClick={() => void unblock()}>Unblock</Button></div>
      <InlineError>{error}</InlineError>
    </Notice>;
  }
  return <Notice label="Read only" className="chat-dm-notice" role="status">
    <p>{cannotSendNotice}</p>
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
  useLiveDirectInbox(community);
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
      if (accessDenied(error)) void router.invalidate();
    }
  }
  const refreshRef = useRef(refreshHeader);
  refreshRef.current = refreshHeader;

  const name = conversationName(conversation);
  const canSend = conversation.canSend;
  const phone = usePhone();
  const controls = useConversationActions(community, conversation, setConversation);
  const source: ThreadSource = {
    kind: "direct",
    base: path,
    scope: "direct:" + conversation.id,
    title: name,
    newestFirst: false,
    active: { conversationId: conversation.id },
    messageUrl: (messageId) => conversationUrl(community.slug, conversation.id, messageId),
    parse: directParse(community, conversation),
    // Loaded messages follow the latest header, not the one they arrived under.
    present: (message) => message.isOwn ? message : { ...message, author: otherAuthor(conversation, name) },
    canPost: canSend,
    canReact: canSend,
    pins: false,
    sharing: false,
    photos: true,
    moderation: false,
    placeholder: "Message " + name,
    composerNotice: <ComposerNotice community={community} conversation={conversation} onChanged={setConversation} />,
    detail: phone ? { ancestors: [messagesAncestor(community, navigate)], actions: controls.actions } : undefined,
    header: () => phone ? controls.notices : <ConversationHeader community={community} name={name} controls={controls} navigate={navigate} />,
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
export function DirectMessagesPage({ community, navigate, startFromEmpty, clearReturnFocus }: {
  community: Community; navigate: Navigate; startFromEmpty: (url: string) => void; clearReturnFocus: () => void;
}) {
  useLiveDirectInbox(community);
  const inbox = useDirectInbox(community.id);
  const phone = usePhone();
  const canMessage = useCanMessage(community);
  const returnToStart = useRouterState({ select: ({ location }) => {
    const origin = location.state.emptyMessagesOrigin;
    return origin?.stage === "return" && origin.communityId === community.id;
  } });
  const emptyStart = useRef<HTMLAnchorElement>(null);
  const empty = inbox.status === "ready" && inbox.items.length === 0;
  useEffect(() => {
    if (!returnToStart || inbox.status === "idle" || inbox.status === "loading") return;
    emptyStart.current?.focus();
    clearReturnFocus();
  }, [returnToStart, inbox.status, clearReturnFocus]);
  const pickerUrl = newMessageUrl(community.slug);
  const start: PageAction = { label: "New message", icon: "pencil", link: <a href={newMessageUrl(community.slug)} onClick={clientLink(navigate)} /> };
  return <section className="chat-page" data-thread="direct-list">
    <PageHeader eyebrow={community.name} title="Chat" placeActions={phone && canMessage ? [start] : undefined} />
    <div className="chat-workspace">
      <ChatRail community={community} active="messages" navigate={navigate} />
      <div className="chat-panel panel">
        <header className="chat-header">
          <h2>Direct Messages</h2>
          <NewMessageLink community={community} navigate={navigate} />
        </header>
        <div className={empty ? "chat-dm-list chat-dm-empty" : "chat-dm-list"} aria-busy={inbox.status === "loading"}>
          {inbox.status === "error" && <div className="row">
            <InlineError>We couldn’t load your direct messages.</InlineError>
            <Button variant="secondary" pending={inbox.retrying === true} aria-disabled={inbox.retrying === true} onClick={() => { if (!inbox.retrying) retryDirectInbox(community.id); }}>Try again</Button>
          </div>}
          {inbox.status === "loading" && <SkeletonList label="Loading conversations" count={skeletonCount("direct-conversations", community.id)} className="chat-dm-items">
            {(row) => <span className="chat-dm-row" aria-hidden="true"><Skeleton shape="round" width="36px" height="36px" />
              <span className="chat-dm-name"><Skeleton shape="inline" width={row % 2 ? "40%" : "55%"} /></span>
              <span className="chat-dm-last"><Skeleton shape="inline" width={row % 2 ? "80%" : "65%"} /></span></span>}
          </SkeletonList>}
          {inbox.status === "ready" && inbox.items.length > 0 && <ul className="chat-dm-items" aria-label="Conversations">
            {inbox.items.map((conversation) => <li key={conversation.id}><ConversationRow community={community} conversation={conversation} navigate={navigate} /></li>)}
          </ul>}
          {inbox.status === "ready" && inbox.items.length > 0 && <p className="hint chat-foot">Only you and the other person can read a direct message, unless one of you reports it.</p>}
          {empty && <EmptyState title="No conversations yet" headingLevel={3} action={canMessage &&
            <Button asChild>
              <a href={pickerUrl} ref={emptyStart} onClick={clientLink(startFromEmpty)}>
                New message
              </a>
            </Button>
          }>Choose a member to start a private conversation.</EmptyState>}
        </div>
        {!empty && <div className="chat-dm-choose">
          <EmptyState title="Choose a conversation or start a new one." headingLevel={3} />
        </div>}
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
export function NewMessagePage({ community, directory, navigate, cancelFromEmpty }: {
  community: Community; directory: MemberDirectory; navigate: Navigate; cancelFromEmpty?: (url: string) => void;
}) {
  useLiveDirectInbox(community);
  const opener = useOpenConversation(community, navigate);
  const [filter, setFilter] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const others = directory.members.filter((member) => member.membershipId !== directory.viewerMembershipId);
  const term = filter.trim().toLocaleLowerCase();
  const shown = term ? others.filter((member) => member.displayName.toLocaleLowerCase().includes(term)) : others;
  const phone = usePhone();
  const fromEmpty = useRouterState({ select: ({ location }) => {
    const origin = location.state.emptyMessagesOrigin;
    return origin?.stage === "picker" && origin.communityId === community.id;
  } });
  const returnToMessages = fromEmpty ? cancelFromEmpty : navigate;
  // Phones name the page in the bar, so its own title is the heading there.
  useEffect(() => { (heading.current ?? document.querySelector<HTMLElement>("main h1"))?.focus({ preventScroll: true }); }, []);
  return <section className="chat-page" data-thread="direct-new">
    <PageHeader eyebrow={community.name} title={phone ? "New Message" : "Chat"} ancestors={phone ? [messagesAncestor(community, returnToMessages)] : undefined} />
    <div className="chat-workspace">
      <ChatRail community={community} active="messages" navigate={navigate} />
      <div className="chat-panel panel">
        {!phone && <header className="chat-header"><h2 ref={heading} tabIndex={-1}>New Message</h2></header>}
        <div className="chat-dm-picker" aria-busy={opener.pending !== undefined}>
          <Field label="Find a member" controlProps={{ value: filter, onChange: (event) => setFilter(event.target.value), autoComplete: "off", maxLength: 100 }} />
          <InlineError>{opener.error}</InlineError>
          {fromEmpty && <div>
            <Button asChild variant="secondary">
              <a href={messagesUrl(community.slug)} onClick={clientLink(returnToMessages)}>Cancel</a>
            </Button>
          </div>}
          {others.length === 0
            ? <p className="hint">You’re the only member so far.</p>
            : shown.length === 0
              ? <p className="hint" role="status">No members match “{filter.trim()}”.</p>
              : <ul className="chat-dm-items" aria-label="Members">
                {shown.map((member) => <li key={member.membershipId}>
                  <button type="button" className="chat-dm-pick" aria-disabled={opener.pending !== undefined} onClick={() => { if (opener.pending === undefined) void opener.open(member.membershipId); }}>
                    <Avatar name={member.displayName} />
                    <span className="chat-dm-name">{member.displayName}</span>
                    <span className="chat-dm-pending">{opener.pending === member.membershipId && <Spinner label="Opening conversation" />}</span>
                  </button>
                </li>)}
              </ul>}
        </div>
      </div>
    </div>
  </section>;
}

/** Opens a direct message to a member: a button, or with `children` whatever they draw from it, such as a page header's action. */
export function MessageMemberAction({ community, membershipId, navigate, label, disabled, variant, children }: {
  community: Community; membershipId: string; navigate?: Navigate; label?: string; disabled?: boolean; variant?: "primary" | "secondary";
  children?: (action: PageAction | undefined, error: string | undefined) => ReactNode;
}) {
  const inbox = useDirectInbox(community.id);
  const opener = useOpenConversation(community, navigate);
  const on = hasFeature(community, "direct-messages");
  useEffect(() => {
    if (on && inbox.status === "idle") void loadDirectInbox(community.id);
  }, [community.id, on, inbox.status]);
  const shown = on && inbox.status === "ready";
  if (children) {
    // Reserve the action's space on a profile before its conversation list arrives.
    return children(on && inbox.status !== "error" ? {
      label: label ?? "Message", icon: "chat", disabled: !shown || disabled === true,
      pending: opener.pending !== undefined, onSelect: () => void opener.open(membershipId),
    } : undefined, shown ? opener.error : undefined);
  }
  if (!shown) return null;
  return <div className="chat-dm-profile-action">
    <Button type="button" variant={variant ?? (label ? "primary" : "secondary")} disabled={disabled} pending={opener.pending !== undefined} aria-disabled={opener.pending !== undefined}
      onClick={() => { if (!disabled && opener.pending === undefined) void opener.open(membershipId); }}>{label ?? "Message"}</Button>
    <InlineError>{opener.error}</InlineError>
  </div>;
}
