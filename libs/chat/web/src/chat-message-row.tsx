import type { ChatMeetupCard as SharedMeetupCard, ChatMessage, SharedThread } from "@folkstead/contracts/chat";
import { canAdminister } from "@folkstead/contracts/community";
import type { Community } from "@folkstead/contracts/community";
import { meetupPhotoContentPath } from "@folkstead/contracts/meetup-photo";
import type { MeetupShareDraft } from "@folkstead/contracts/meetup";
import { Avatar } from "@folkstead/ui/controls";
import { memberPhoto, urls } from "#platform/web";
import { MeetupStatus, MeetupTime } from "#meetups/web/shell";
import { celebrationMilestoneLabel } from "@folkstead/contracts/chat";
import { Icon } from "@folkstead/ui/icons";
import { MessageBubble } from "./chat-message";
import { ChatQuickInviteCard } from "./chat-quick-invite";
import { ChatPhoto, ProtectedPhoto } from "#messaging/web";
import { ReportMessageForm } from "./chat-reports";
import { SenderCard } from "./sender-card";
import { clientLink } from "./chat-links";
import { MessageText } from "#messaging/web";
import { attachmentQuote } from "./thread-messages";
import { DailyTipCard } from "./daily-tips";
import { DailyRoundupCard } from "./daily-roundup";
import type { ChatDraftAttachment } from "#messaging/web";
import type { ThreadSource } from "./chat";
import { ChatPollCard } from "./chat-poll";

type ChatCardProps = {
  slug: string;
  navigate: ((url: string) => void) | undefined;
  id?: string | undefined;
};

function ChatMeetupCard({ meetup, slug, navigate, id }: ChatCardProps & { meetup: MeetupShareDraft }) {
  return <div className="chat-card" id={id}>
    <span className="chat-card-kind">Meetup</span>
    <a className="item-title" href={`/c/${encodeURIComponent(slug)}/meetups/${encodeURIComponent(meetup.id)}`} onClick={clientLink(navigate)}>{meetup.title}</a>
    <MeetupTime meetup={meetup} />
    <MeetupStatus meetup={meetup} />
  </div>;
}

function ChatMessageMeetup({ meetup, ...props }: ChatCardProps & { meetup: SharedMeetupCard }) {
  if (!meetup.available) return <p className="hint chat-gone" id={props.id}>This meetup is no longer available.</p>;
  return <ChatMeetupCard meetup={meetup} {...props} />;
}

function ChatThreadCard({ thread, slug, navigate, id }: ChatCardProps & { thread: SharedThread }) {
  if (!thread.available) {
    return <p className="hint chat-gone" id={id}>This discussion is no longer available.</p>;
  }
  return <div className="chat-card" id={id}>
    <span className="chat-card-kind">Discussion</span>
    <a className="item-title" href={`/c/${encodeURIComponent(slug)}/conversations/${encodeURIComponent(thread.id)}`} onClick={clientLink(navigate)}>{thread.title}</a>
  </div>;
}

export function ChatAttachmentCard({ attachment, ...props }: ChatCardProps & { attachment: ChatDraftAttachment }) {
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

/** An activity notice: a small centered pill in the feed's order, with no actions, reactions, or read tracking. */
export function ChatNotice({ message, slug, navigate }: { message: ChatMessage; slug: string; navigate: ((url: string) => void) | undefined }) {
  const { notice } = message;
  if (!notice || notice.kind === "celebration") return null;
  if (notice.kind === "daily-tip") return <DailyTipCard id={message.id} text={notice.text} slug={slug} navigate={navigate} />;
  if (notice.kind === "daily-roundup") return <DailyRoundupCard id={message.id} roundup={notice} postedAt={message.createdAt} slug={slug} navigate={navigate} />;
  const name = message.author?.displayName ?? "A member";
  return <p className="chat-join-notice" id={"message-" + message.id} data-notice={notice.kind}>
    {notice.kind === "member-joined"
      ? <>{name} joined the community.</>
      : <>{name} is attending <a href={`/c/${encodeURIComponent(slug)}/meetups/${encodeURIComponent(notice.meetup.id)}`} onClick={clientLink(navigate)}>{notice.meetup.title}</a>!</>}
  </p>;
}

export function ChatMessageRow({ message, community, source, navigate, highlighted, grouped, onReply, onChanged }: {
  message: ChatMessage;
  community: Community;
  source: ThreadSource;
  navigate: ((url: string) => void) | undefined;
  highlighted: boolean;
  grouped: boolean;
  onReply: () => void;
  onChanged: (message: ChatMessage) => void;
}) {
  if (message.notice?.kind === "celebration") {
    return <ChatCelebrationRow message={message} community={community} source={source} navigate={navigate} highlighted={highlighted} onReply={onReply} onChanged={onChanged} />;
  }
  const name = message.author?.displayName ?? (message.meetupPhoto?.available === false ? "Meetup photo" : "Former member");
  const markers = <>{message.edited && !message.removed && <span className="meta"> · Edited</span>}{message.pinned && !message.removed && <span className="meta"> · Pinned</span>}</>;
  const { role } = community.membership;
  const moderator = canAdminister(role);
  const quotation = message.quote && <blockquote className="hint chat-quote"><a href={source.messageUrl(message.quote.messageId)} onClick={clientLink(navigate)}>
    <p>{message.quote.unavailable ? "Original message unavailable" : message.quote.body}</p>
    {message.quote.edited && !message.quote.unavailable && <span className="meta">Edited</span>}
  </a></blockquote>;
  return <MessageBubble message={message} messagePath={source.base + "/messages/" + encodeURIComponent(message.id)}
    parseMessage={source.parse.message} shareLink={urls.share(source.messageUrl(message.id))} fallbackText={attachmentQuote(message)}
    canPost={source.canPost && !message.quickInvite} canReact={source.canReact && !message.quickInvite}
    canPin={source.pins && role === "owner" && !message.quickInvite} canRemove={!message.quickInvite && (message.isOwn || (source.moderation && moderator))}
    report={!message.quickInvite && !message.isOwn && message.author
      ? (close) => <ReportMessageForm community={community} thread={{ base: source.base, direct: source.kind === "direct", pageSchema: source.parse.page }} message={message} onChanged={onChanged} onLink={clientLink(navigate)} onClose={close} />
      : undefined}
    mentions={source.kind === "feed" ? { communityId: community.id, everyone: moderator } : undefined}
    highlighted={highlighted} grouped={grouped} onReply={onReply} onChanged={onChanged}>
    {grouped && quotation}
    {grouped ? <>
      <span className="sr-only">{name}</span>
      {(message.edited || message.pinned) && !message.removed && <p className="chat-message-meta">{markers}</p>}
    </> : <p className="chat-message-meta">
      {message.author && !message.isOwn
        ? <SenderCard community={community.id} slug={community.slug} membershipId={message.author.id} name={name} photoVersion={message.author.photoVersion} navigate={navigate} />
        : <>
          <Avatar name={name} photo={message.author ? memberPhoto(community.id, message.author.id, message.author.photoVersion) : undefined} />
          <span className="author">{name}</span>
        </>}
      {markers}
    </p>}
    {!grouped && quotation}
    {!message.removed && message.photo && <ChatPhoto message={message} photo={message.photo} messagePath={source.base + "/messages/" + encodeURIComponent(message.id)} name={name} />}
    {!message.removed && message.photoHidden && !message.body && <p className="hint chat-gone">This photo is no longer available.</p>}
    {message.removed ? <p className="reading-text">Message removed</p> : message.body && (message.poll
      ? <ChatPollCard messageId={message.id} question={message.body} poll={message.poll} source={source} onChanged={onChanged} />
      : <MessageText body={message.body} mentions={message.mentions} />)}
    {!message.removed && message.quickInvite && <ChatQuickInviteCard card={message.quickInvite} community={community} navigate={navigate} />}
    {!message.removed && message.meetupPhoto && <div className="chat-card">
      <span className="chat-card-kind">Meetup photo</span>
      {message.meetupPhoto.available ? <>
        <ProtectedPhoto name={name} message={message} photo={message.meetupPhoto}
          src={urls.api(meetupPhotoContentPath(community.id, message.meetupPhoto.meetupId, message.meetupPhoto.id))} />
        <a className="item-title" href={`/c/${encodeURIComponent(community.slug)}/meetups/${message.meetupPhoto.meetupId}#meetup-photos`}
          onClick={clientLink(navigate)}>{message.meetupPhoto.title}</a>
      </> : <p className="hint">This photo is unavailable.</p>}
    </div>}
    {!message.removed && message.meetup && <ChatMessageMeetup meetup={message.meetup} slug={community.slug} navigate={navigate} />}
    {!message.removed && message.thread && <ChatThreadCard thread={message.thread} slug={community.slug} navigate={navigate} />}
  </MessageBubble>;
}

/**
 * A celebration: a notice from the member celebrated that members can react to and reply to. It is never edited,
 * removed, pinned, reported, or grouped, and it shows no sender card, only the milestone, never the date.
 */
export function ChatCelebrationRow({ message, community, source, navigate, highlighted, onReply, onChanged }: {
  message: ChatMessage;
  community: Community;
  source: ThreadSource;
  navigate: ((url: string) => void) | undefined;
  highlighted: boolean;
  onReply: () => void;
  onChanged: (message: ChatMessage) => void;
}) {
  const { notice } = message;
  if (notice?.kind !== "celebration") return null;
  const name = message.author?.displayName ?? "Former member";
  return <MessageBubble message={message} messagePath={source.base + "/messages/" + encodeURIComponent(message.id)}
    parseMessage={source.parse.message} shareLink={urls.share(source.messageUrl(message.id))} fallbackText={attachmentQuote(message)}
    canPost={source.canPost} canReact={source.canReact} canPin={false} canRemove={false} report={undefined} mentions={undefined}
    highlighted={highlighted} grouped={false} onReply={onReply} onChanged={onChanged}>
    {message.quote && <blockquote className="hint chat-quote"><a href={source.messageUrl(message.quote.messageId)} onClick={clientLink(navigate)}>
      <p>{message.quote.unavailable ? "Original message unavailable" : message.quote.body}</p>
    </a></blockquote>}
    <p className="chat-message-meta"><span className="avatar" aria-hidden="true"><Icon name="sparkles" size={16} /></span><span className="author">Celebration</span></p>
    <div className="chat-card chat-celebration">
      <span className="chat-card-kind">Celebration</span>
      <p className="chat-celebration-member"><Avatar name={name} photo={message.author ? memberPhoto(community.id, message.author.id, message.author.photoVersion) : undefined} /><span className="font-semibold">Congratulations, {name}!</span></p>
      <p>{celebrationMilestoneLabel(notice.milestone)} since their {notice.fieldName}</p>
    </div>
  </MessageBubble>;
}
