import { useId } from "react";
import type { DirectConversation } from "../../../../../libs/contracts/src/direct-message";
import type { Community } from "../../../../../libs/contracts/src/community";
import { UnreadCount } from "../../../../../libs/ui/src/controls";
import { clientLink, conversationUrl, feedUrl, messagesUrl, newMessageUrl } from "./chat-links";
import { useDirectInbox } from "./direct-inbox";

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

function MutedIcon() {
  return <svg className="chat-dm-muted" aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 8a6 6 0 0 1 9.3-5M18 8c0 3 .8 5 2 7H4M10 20a2 2 0 0 0 4 0M3 3l18 18" /></svg>;
}

/** One conversation as a link: the other member's name, with muted and unread status for assistive technology too. */
export function ConversationLink({ community, conversation, current, navigate }: {
  community: Community;
  conversation: DirectConversation;
  current: boolean;
  navigate: ((url: string) => void) | undefined;
}) {
  const unread = conversation.unreadCount;
  return <a className="chat-dm-link" href={conversationUrl(community.slug, conversation.id)} onClick={clientLink(navigate)} aria-current={current ? "page" : undefined}>
    <span className="chat-dm-name">{conversationName(conversation)}</span>
    {conversation.muted && <><MutedIcon /><span className="sr-only">, muted</span></>}
    {unread > 0 && <><UnreadCount>{shownCount(unread)}</UnreadCount><span className="sr-only">, {unread} unread {unread === 1 ? "message" : "messages"}</span></>}
  </a>;
}

/** The icon link that starts a new conversation. Callers decide where it sits and whether phones see it. */
export function NewMessageLink({ community, navigate, phone = false }: {
  community: Community;
  navigate: ((url: string) => void) | undefined;
  /** Phones reach New message from the conversation list, so most placements hide it there. */
  phone?: boolean;
}) {
  const { status, enabled } = useDirectInbox(community.id);
  if (status !== "ready" || !enabled) return null;
  return <a className="chat-new-message" data-phone={phone || undefined} href={newMessageUrl(community.slug)} onClick={clientLink(navigate)} aria-label="New message" title="New message">
    <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>
  </a>;
}

/**
 * The Chat feed list: the two shared feeds, then direct messages. Direct messages show only once their list has
 * loaded, as a group of conversations on desktop and as one Messages tab on phones.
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
  return <nav className="chat-feeds" aria-label="Chat feeds">
    <p className="chat-community-name">{community.name}</p>
    <a href={feedUrl(community.slug, "community")} onClick={link} aria-current={active === "community" ? "page" : undefined}>Community Chat</a>
    <a href={feedUrl(community.slug, "announcements")} onClick={link} aria-current={active === "announcements" ? "page" : undefined}>Announcements</a>
    {inbox.status === "ready" && <>
      <a className="chat-messages-tab" href={messagesUrl(community.slug)} onClick={link} aria-label={"Direct Messages" + (unread > 0 ? ", " + unread + " unread" : "")} aria-current={active === "messages" || open ? "page" : undefined}>
        Messages{unread > 0 && <UnreadCount>{shownCount(unread)}</UnreadCount>}
      </a>
      <div className="chat-dm-group" role="group" aria-labelledby={headingId}>
        <p className="chat-community-name" id={headingId}>Direct Messages</p>
        {inbox.items.map((conversation) => <ConversationLink key={conversation.id} community={community} conversation={conversation}
          current={conversation.id === open} navigate={navigate} />)}
        {inbox.items.length === 0 && <p className="hint chat-dm-note">{inbox.enabled ? "No conversations yet." : "Direct messages are turned off."}</p>}
      </div>
    </>}
  </nav>;
}
