import { chatMeetupQuote, chatPhotoQuote, chatThreadQuote } from "#chat/contracts";
import { celebrationMilestoneLabel, chatQuoteExcerptLength } from "@folkstead/contracts/chat";
import type { ChatMessage } from "@folkstead/contracts/chat";
import { messageExcerpt } from "@folkstead/contracts/message-markdown";

/** A photo without words, while its place has photos off. */
export const photoGone = "This photo is no longer available.";

export function attachmentQuote(message: Pick<ChatMessage, "thread" | "photo" | "photoHidden" | "notice" | "author" | "quickInvite" | "meetupPhoto">) {
  if (message.quickInvite) return "Quick invite";
  if (message.meetupPhoto) return message.meetupPhoto.available ? "Shared a Meetup photo" : "This photo is unavailable.";
  if (message.notice?.kind === "celebration") {
    return "Celebrating " + (message.author?.displayName ?? "Former member") + ": " + celebrationMilestoneLabel(message.notice.milestone);
  }
  if (message.photoHidden) return photoGone;
  return message.photo ? chatPhotoQuote : message.thread ? chatThreadQuote : chatMeetupQuote;
}

const groupWindow = 5 * 60 * 1000;

function sameDay(left: Date, right: Date) {
  return left.toDateString() === right.toDateString();
}

/** True when a message is the first of its local day, so a day chip goes above it. */
export function startsDay(previous: ChatMessage | undefined, message: ChatMessage) {
  return !previous || !sameDay(new Date(previous.createdAt), new Date(message.createdAt));
}

/** True when a message continues the previous one's group: the same sender within five minutes, with nothing between them. */
export function groupsWithPrevious(previous: ChatMessage | undefined, message: ChatMessage, unreadStart: number | null) {
  if (!previous || previous.removed || message.removed || previous.notice || message.notice || previous.quickInvite || message.quickInvite) return false;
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

/** Cards compare by Meetup version; when availability differs, the newer copy of the message decides. */
function newerMeetup(left: ChatMessage["meetup"], right: ChatMessage["meetup"], text: ChatMessage) {
  if (!left) return right;
  if (!right) return left;
  if (left.available && right.available) {
    if (left.version !== right.version) return right.version > left.version ? right : left;
    const leftReply = left.viewerReply;
    const rightReply = right.viewerReply;
    if (leftReply && rightReply && leftReply.proposalRevision === rightReply.proposalRevision && rightReply.replyVersion < leftReply.replyVersion) return left;
    return right;
  }
  return text.meetup;
}

export function newerMessage(left: ChatMessage | undefined, right: ChatMessage) {
  if (!left) return right;
  if (right.removed) return right;
  if (left.removed) return left;
  const text = right.version >= left.version ? right : left;
  const reactions = right.reactionRevision >= left.reactionRevision ? right : left;
  const pin = right.pinRevision >= left.pinRevision ? right : left;
  const poll = (right.poll?.revision ?? 0) >= (left.poll?.revision ?? 0) ? right.poll : left.poll;
  return {
    ...text,
    quote: newerQuote(left.quote, right.quote),
    meetup: newerMeetup(left.meetup, right.meetup, text),
    thread: text.thread,
    reactions: reactions.reactions,
    reactionRevision: reactions.reactionRevision,
    pinned: pin.pinned,
    pinRevision: pin.pinRevision,
    poll,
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
      const unavailable = source.removed || source.meetupPhoto?.available === false;
      merged.set(id, { ...loaded, quote: {
        messageId: source.id,
        version: source.version,
        body: unavailable ? null : source.body === null ? attachmentQuote(source) : messageExcerpt(source.body, chatQuoteExcerptLength),
        edited: source.edited,
        unavailable,
      } });
    }
  }
  return [...merged.values()].sort((left, right) => left.sequence - right.sequence);
}
