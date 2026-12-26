import type { ChatMessage } from "@folkstead/contracts/chat";
import type { ChatDraftAttachment, ChatOutbound } from "#messaging/web";

/**
 * How long a message waits for its answer before the member may retry or discard it. A message is a few KB, so by then a
 * phone has usually sent anything it lost four times over. Nothing is cancelled at this point.
 */
export const messageWait = 15_000;

/**
 * How long an upload may go without moving before the same choice. The browser counts bytes as sent once they are queued, and
 * 30 seconds is enough for about 190 KB of those on a 50 kbps phone connection.
 */
export const uploadWait = 30_000;

/** How far apart the server's clock and the device's may be when a message is matched to the one that waits. */
const clockDifference = 60_000;

/** Watches one try at sending: calls `onLate` when it has gone quiet for longer than was allowed. */
export function watchSend(onLate: () => void) {
  const request = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lateAt = Infinity;
  function stop() {
    clearTimeout(timer);
    lateAt = Infinity;
  }
  function late() {
    stop();
    onLate();
  }
  return {
    signal: request.signal,
    /** Starts the wait, or starts it over. */
    allow(wait: number) {
      stop();
      lateAt = Date.now() + wait;
      timer = setTimeout(late, wait);
    },
    /** Timers can stand still while the page is in the background, so on return the clock decides. */
    noticeLate() { if (Date.now() >= lateAt) late(); },
    stop,
    cancel() {
      stop();
      request.abort();
    },
  };
}

function carries(message: ChatMessage, attachment: ChatDraftAttachment | undefined) {
  const { meetup, thread, photo } = message;
  if (attachment?.kind === "meetup") return !!meetup?.available && meetup.title === attachment.meetup.title;
  if (attachment?.kind === "thread") return !!thread?.available && thread.id === attachment.thread.id;
  if (attachment) return !!photo && photo.width === attachment.uploaded?.width && photo.height === attachment.uploaded.height;
  return !meetup && !thread && !photo && !message.photoHidden && !message.quickInvite && !message.meetupPhoto;
}

/**
 * True when a message that arrived is the one still waiting for its answer. The server does not say which send a message came
 * from, so it must be the member's own, with the same content, and newer than everything the conversation had when it was sent.
 */
export function isSentMessage(message: ChatMessage, { body, quoteMessageId, attachment, unanswered }: ChatOutbound) {
  return !!unanswered && message.isOwn && !message.removed && !message.notice && !message.poll
    && message.sequence > unanswered.after && Date.parse(message.createdAt) >= unanswered.since - clockDifference
    && (message.body ?? "") === body && message.quote?.messageId === quoteMessageId && carries(message, attachment);
}
