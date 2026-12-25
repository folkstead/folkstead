import { useId } from "react";
import type { ReactNode } from "react";
import type { DirectConversation, DirectLastMessage } from "#direct-messages/contracts";
import type { Community } from "@folkstead/contracts/community";
import { hasFeature } from "@folkstead/contracts/features";
import { Avatar, Button, InlineError, UnreadCount } from "@folkstead/ui/controls";
import { Icon } from "@folkstead/ui/icons";
import { formatFullTime, formatNearPosted, localZone, memberPhoto, useNow } from "#platform/web";
import type { ChatFeed } from "@folkstead/contracts/chat";
import { clientLink, conversationUrl, feedUrl, messagesUrl, newMessageUrl } from "./chat-links";
import { useFeedUnread } from "./chat-nav-unread";
import { retryDirectInbox, useDirectInbox } from "./direct-inbox";
import { photoGone } from "./thread-messages";

/** The rail entry that is current: a shared feed, the conversation list, or one conversation. */
export type RailSelection = "community" | "announcements" | "messages" | { conversationId: string };

export const formerMember = "Former member";
const displayLimit = 99;

export function shownCount(count: number) {
  return count > displayLimit ? displayLimit + "+" : String(count);
}

export function conversationName(conversation: DirectConversation) {
  return conversation.otherMember.displayName ?? formerMember;
}

/** Whether a conversation is muted and how much is unread, in words for assistive technology too. */
function ConversationStatus({ conversation: { muted, unreadCount } }: { conversation: DirectConversation }) {
  return <>
    {muted && <><Icon name="bell-off" size={16} className="chat-dm-muted" /><span className="sr-only">, muted</span></>}
    {unreadCount > 0 && <><UnreadCount>{shownCount(unreadCount)}</UnreadCount><span className="sr-only">, {unreadCount} unread {unreadCount === 1 ? "message" : "messages"}</span></>}
  </>;
}

/** The last message on one line. `DirectLastMessage` says who receives it; keep it on this page. */
function lastLine(last: DirectLastMessage | undefined) {
  if (!last) return "No messages yet";
  if (last.kind === "removed") return "Message removed";
  if (last.kind === "photo-unavailable") return photoGone;
  return (last.isOwn ? "You: " : "") + (last.kind === "text" ? last.text : last.kind === "photo" ? "Photo" : "Poll");
}

/** One conversation in the phone's list: who, the last line, when, and whether it is unread or muted. */
export function ConversationRow({ community, conversation, navigate }: {
  community: Community;
  conversation: DirectConversation;
  navigate: ((url: string) => void) | undefined;
}) {
  const now = useNow();
  const zone = localZone();
  const name = conversationName(conversation);
  return <a className="chat-dm-row" href={conversationUrl(community.slug, conversation.id)} onClick={clientLink(navigate)} data-unread={conversation.unreadCount > 0 || undefined}>
    <Avatar name={name} photo={memberPhoto(community.id, conversation.otherMember.membershipId, conversation.otherMember.photoVersion)} />
    <span className="chat-dm-name">{name}<span className="sr-only">. </span></span>
    <span className="chat-dm-last">{lastLine(conversation.lastMessage)}<span className="sr-only">. </span></span>
    <time dateTime={conversation.lastActivityAt} title={formatFullTime(conversation.lastActivityAt, zone)}>{formatNearPosted(conversation.lastActivityAt, zone, now)}</time>
    <span className="chat-dm-status"><ConversationStatus conversation={conversation} /></span>
  </a>;
}

/** One conversation as a link in the rail: the other member's name, with muted and unread status. */
export function ConversationLink({ community, conversation, current, navigate }: {
  community: Community;
  conversation: DirectConversation;
  current: boolean;
  navigate: ((url: string) => void) | undefined;
}) {
  return <a className="chat-dm-link" href={conversationUrl(community.slug, conversation.id)} onClick={clientLink(navigate)} aria-current={current ? "page" : undefined}>
    <span className="chat-dm-name">{conversationName(conversation)}</span>
    <ConversationStatus conversation={conversation} />
  </a>;
}

/** The conversations could not be loaded, with a retry. Phones show it on the Messages page and wider screens in the rail. */
export function InboxError({ communityId }: { communityId: string }) {
  const { retrying = false } = useDirectInbox(communityId);
  return <div className="row">
    <InlineError>We couldn’t load your direct messages.</InlineError>
    <Button variant="secondary" pending={retrying} aria-disabled={retrying} onClick={() => { if (!retrying) retryDirectInbox(communityId); }}>Try again</Button>
  </div>;
}

/** Whether the member can start a conversation: Direct Messages is on and its list has loaded. */
export function useCanMessage(community: Community) {
  const { status } = useDirectInbox(community.id);
  return hasFeature(community, "direct-messages") && status === "ready";
}

/** The icon link in the panel header that starts a new conversation. Phones have it in the bar of the conversation list instead. */
export function NewMessageLink({ community, navigate }: { community: Community; navigate: ((url: string) => void) | undefined }) {
  if (!useCanMessage(community)) return null;
  return <a className="chat-new-message" href={newMessageUrl(community.slug)} onClick={clientLink(navigate)} aria-label="New message" title="New message">
    <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>
  </a>;
}

/**
 * The Chat feed list: the shared feeds that are on, then direct messages. Phones show it as tabs in the band under the
 * place bar, with a shorter name for Community Chat. Direct messages show only while that feature is on and once their
 * list has loaded or failed to, as a group of conversations on desktop and as one Messages tab on phones.
 */
export function ChatRail({ community, active, navigate }: {
  community: Community;
  active: RailSelection;
  navigate?: ((url: string) => void) | undefined;
}) {
  const inbox = useDirectInbox(community.id);
  const headingId = useId();
  const open = typeof active === "object" ? active.conversationId : undefined;
  const link = clientLink(navigate);
  const unread = inbox.unread ?? 0;
  const feeds = useFeedUnread(community.id);
  const feedLink = (feed: ChatFeed, label: ReactNode) => {
    const current = active === feed;
    const count = current ? 0 : feeds?.[feed] ?? 0;
    return <a href={feedUrl(community.slug, feed)} onClick={link} aria-current={current ? "page" : undefined}
      aria-description={count ? `${count} unread ${count === 1 ? "message" : "messages"}` : undefined}>
      <span className="chat-feed-name">{label}</span>{count > 0 && <UnreadCount>{shownCount(count)}</UnreadCount>}
    </a>;
  };
  return <nav className="chat-feeds" aria-label="Chat feeds">
    <p className="chat-community-name">{community.name}</p>
    {feedLink("community", <>Community<span className="chat-feed-rest"> Chat</span></>)}
    {hasFeature(community, "announcements") && feedLink("announcements", "Announcements")}
    {hasFeature(community, "direct-messages") && (inbox.status === "ready" || inbox.status === "error") && <>
      <a className="chat-messages-tab" href={messagesUrl(community.slug)} onClick={link} aria-label={"Direct Messages" + (unread > 0 ? ", " + unread + " unread" : "")} aria-current={active === "messages" || open ? "page" : undefined}>
        <span className="chat-feed-name">Messages</span>{unread > 0 && <UnreadCount>{shownCount(unread)}</UnreadCount>}
      </a>
      <div className="chat-dm-group" role="group" aria-labelledby={headingId}>
        <p className="chat-community-name" id={headingId}>Direct Messages</p>
        {inbox.items.map((conversation) => <ConversationLink key={conversation.id} community={community} conversation={conversation}
          current={conversation.id === open} navigate={navigate} />)}
        {inbox.status === "error" && <div className="chat-dm-note"><InboxError communityId={community.id} /></div>}
        {inbox.status === "ready" && inbox.items.length === 0 && <p className="hint chat-dm-note">No conversations yet.</p>}
      </div>
    </>}
  </nav>;
}
