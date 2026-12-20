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
import { MessageBubble, MessageTime, PostTime } from "./chat-message";
import { ChatQuickInviteCard } from "./chat-quick-invite";
import { ChatPhoto, ProtectedPhoto } from "#messaging/web";
import { ReportMessageForm } from "./chat-reports";
import { SenderCard } from "./sender-card";
import { clientLink } from "./chat-links";
import { MessageText } from "#messaging/web";
import { attachmentQuote, photoGone } from "./thread-messages";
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

/** A shared item this viewer can no longer open: one plain line in the card shape, which carries the focus ring and highlight. */
function ChatGoneCard({ id, children }: { id: string | undefined; children: string }) {
  return <div className="chat-card" id={id}><p className="hint chat-gone">{children}</p></div>;
}

function ChatMessageMeetup({ meetup, ...props }: ChatCardProps & { meetup: SharedMeetupCard }) {
  if (!meetup.available) return <ChatGoneCard id={props.id}>This meetup is no longer available.</ChatGoneCard>;
  return <ChatMeetupCard meetup={meetup} {...props} />;
}

function ChatThreadCard({ thread, slug, navigate, id }: ChatCardProps & { thread: SharedThread }) {
  if (!thread.available) return <ChatGoneCard id={id}>This discussion is no longer available.</ChatGoneCard>;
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

function MessageQuote({ quote, source, navigate }: { quote: NonNullable<ChatMessage["quote"]>; source: ThreadSource; navigate: ChatCardProps["navigate"] }) {
  return <blockquote className="hint chat-quote"><a href={source.messageUrl(quote.messageId)} onClick={clientLink(navigate)}>
    <p>{quote.unavailable ? "Original message unavailable" : quote.body}</p>
    {quote.edited && !quote.unavailable && <span className="meta">Edited</span>}
  </a></blockquote>;
}

export function ChatMessageRow({ message, community, source, navigate, highlighted, grouped, last, post, unread, onReply, onChanged }: {
  message: ChatMessage;
  community: Community;
  source: ThreadSource;
  navigate: ((url: string) => void) | undefined;
  highlighted: boolean;
  /** It continues the group above it. */
  grouped: boolean;
  /** Nothing after it continues its group. */
  last: boolean;
  /** Draws an announcement as a card that stands alone, with everything about its author at the top. */
  post: boolean;
  /** Marks a post the member had not read when the page opened. */
  unread: boolean;
  onReply: () => void;
  onChanged: (message: ChatMessage) => void;
}) {
  if (message.notice?.kind === "celebration") {
    return <ChatCelebrationRow message={message} community={community} source={source} navigate={navigate} highlighted={highlighted} onReply={onReply} onChanged={onChanged} />;
  }
  const name = message.author?.displayName ?? (message.meetupPhoto?.available === false ? "Meetup photo" : "Former member");
  const marks = message.removed ? "" : [message.edited && "Edited", message.pinned && "Pinned"].filter(Boolean).join(" · ");
  const time = <MessageTime at={message.createdAt} />;
  // The group shows its name and time once: above its first bubble, or under the last of the viewer's own.
  const named = !message.isOwn && !grouped;
  const timed = message.isOwn && last;
  const face = <Avatar name={name} photo={message.author ? memberPhoto(community.id, message.author.id, message.author.photoVersion) : undefined} />;
  const author = message.author
    ? <SenderCard community={community.id} slug={community.slug} membershipId={message.author.id} name={name} navigate={navigate} />
    : <span className="author">{name}</span>;
  const { role } = community.membership;
  const moderator = canAdminister(role);
  const text = message.removed ? <p className="reading-text">Message removed</p>
    : message.body && !message.poll && <MessageText body={message.body} mentions={message.mentions} />;
  const photo = !message.removed && message.photo;
  const gone = !message.removed && message.photoHidden && !message.body;
  const messagePath = source.base + "/messages/" + encodeURIComponent(message.id);
  return <MessageBubble message={message} messagePath={messagePath}
    parseMessage={source.parse.message} shareLink={urls.share(source.messageUrl(message.id))} fallbackText={attachmentQuote(message)} author={name} post={post}
    canPost={source.canPost && !message.quickInvite} canReact={source.canReact && !message.quickInvite}
    canPin={source.pins && role === "owner" && !message.quickInvite} canRemove={!message.quickInvite && (message.isOwn || (source.moderation && moderator))}
    report={!message.quickInvite && !message.isOwn && message.author
      ? (close) => <ReportMessageForm community={community} thread={{ base: source.base, direct: source.kind === "direct", pageSchema: source.parse.page }} message={message} onChanged={onChanged} onLink={clientLink(navigate)} onClose={close} />
      : undefined}
    mentions={source.kind === "feed" ? { communityId: community.id, everyone: moderator } : undefined}
    highlighted={highlighted} grouped={grouped} last={last} onReply={onReply} onChanged={onChanged}
    sender={post ? <header className="chat-post-head">
      {face}
      <div>{author}<p className="chat-message-meta"><PostTime at={message.createdAt} />{marks && <span>· {marks}</span>}</p></div>
      {unread && <span className="chat-post-unread"><span className="sr-only">Unread</span></span>}
    </header> : named ? <p className="chat-message-meta">
      {author}
      {time}
      {marks && <span>· {marks}</span>}
    </p> : <>
      <span className="sr-only">{name}{!timed && <>, {time}</>}</span>
      {marks && !message.isOwn && <p className="chat-message-meta">{marks}</p>}
    </>}
    avatar={!post && !message.isOwn && last && face}
    foot={!post && message.isOwn && (timed || marks) && <p className="chat-message-meta">{marks && <span>{marks}{timed && " ·"}</span>}{timed && time}</p>}
    cards={!message.removed && <>
      {message.poll && message.body && <ChatPollCard messageId={message.id} question={message.body} poll={message.poll} source={source} onChanged={onChanged} />}
      {message.quickInvite && <ChatQuickInviteCard card={message.quickInvite} community={community} navigate={navigate} />}
      {message.meetupPhoto && <div className="chat-card">
        <span className="chat-card-kind">Meetup photo</span>
        {message.meetupPhoto.available ? <>
          <ProtectedPhoto name={name} message={message} photo={message.meetupPhoto}
            src={urls.api(meetupPhotoContentPath(community.id, message.meetupPhoto.meetupId, message.meetupPhoto.id))} />
          <a className="item-title" href={`/c/${encodeURIComponent(community.slug)}/meetups/${message.meetupPhoto.meetupId}#meetup-photos`}
            onClick={clientLink(navigate)}>{message.meetupPhoto.title}</a>
        </> : <p className="hint">This photo is unavailable.</p>}
      </div>}
      {message.meetup && <ChatMessageMeetup meetup={message.meetup} slug={community.slug} navigate={navigate} />}
      {message.thread && <ChatThreadCard thread={message.thread} slug={community.slug} navigate={navigate} />}
    </>}>
    {(message.quote || photo || gone || text) && <>
      {message.quote && <MessageQuote quote={message.quote} source={source} navigate={navigate} />}
      {photo && <ChatPhoto message={message} photo={photo} messagePath={messagePath} name={name} />}
      {gone && <p className="hint chat-gone">{photoGone}</p>}
      {text}
    </>}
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
    parseMessage={source.parse.message} shareLink={urls.share(source.messageUrl(message.id))} fallbackText={attachmentQuote(message)} author={name} post={false}
    canPost={source.canPost} canReact={source.canReact} canPin={false} canRemove={false} report={undefined} mentions={undefined}
    highlighted={highlighted} grouped={false} last onReply={onReply} onChanged={onChanged}
    sender={<p className="chat-message-meta"><span className="author">Celebration</span><MessageTime at={message.createdAt} /></p>}
    avatar={<span className="avatar" aria-hidden="true"><Icon name="sparkles" size={18} /></span>}
    cards={<div className="chat-card chat-celebration">
      <span className="chat-card-kind">Celebration</span>
      <p className="chat-celebration-member"><Avatar name={name} photo={message.author ? memberPhoto(community.id, message.author.id, message.author.photoVersion) : undefined} /><span className="font-semibold">Congratulations, {name}!</span></p>
      <p>{celebrationMilestoneLabel(notice.milestone)} since their {notice.fieldName}</p>
    </div>}>
    {message.quote && <MessageQuote quote={message.quote} source={source} navigate={navigate} />}
  </MessageBubble>;
}
