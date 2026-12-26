import type { ChatMessage, ChatPhotoUpload } from "@folkstead/contracts/chat";
import type { MeetupShareDraft } from "@folkstead/contracts/meetup";

/** A chosen photo: it is uploaded once the member sends, under its own key so a retry reuses the stored upload. */
export type ChatDraftPhoto = { kind: "photo"; file: File; previewUrl: string | undefined; uploadKey: string; uploaded?: ChatPhotoUpload };
export type ChatDraftAttachment =
  | { kind: "meetup"; meetup: MeetupShareDraft }
  | { kind: "thread"; thread: { id: string; title: string } }
  | ChatDraftPhoto;
export type ChatSendAttempt = { body: string; quoteMessageId?: string; attachment?: ChatDraftAttachment; key: string };
/** The message a conversation is sending. It outlives the view, so leaving and returning finds it as it is. */
export type ChatOutbound = ChatSendAttempt & {
  /** `slow`: it still waits for an answer, for so long that the member may retry or discard it. */
  status: "sending" | "slow" | "failed";
  /** The latest try. Each is its own, so the end of one that was given up or replaced changes nothing. */
  request: { cancel: () => void; noticeLate: () => void };
  /** Set when the server may have the message without having said so: when it was first asked, and the latest message known then. */
  unanswered: { since: number; after: number } | undefined;
};

export function attachmentId(value: ChatDraftAttachment) {
  return value.kind === "meetup" ? value.meetup.id : value.kind === "thread" ? value.thread.id : value.uploadKey;
}

export function attachmentTitle(value: ChatDraftAttachment) {
  return value.kind === "meetup" ? value.meetup.title : value.kind === "thread" ? value.thread.title : "Photo";
}

/** Frees the preview of a photo that will not be sent. */
export function releaseAttachment(value: ChatDraftAttachment | undefined) {
  if (value?.kind === "photo" && value.previewUrl) URL.revokeObjectURL(value.previewUrl);
}

export function sameAttachment(left: ChatDraftAttachment, right: ChatDraftAttachment) {
  return left.kind === right.kind && attachmentId(left) === attachmentId(right);
}

const drafts = new Map<string, string>();
const replies = new Map<string, ChatMessage>();
const attachments = new Map<string, ChatDraftAttachment>();
const incoming = new Map<string, ChatDraftAttachment>();
const outbound = new Map<string, ChatOutbound>();
/** Every send under way, also one whose community the member has left, where it still finishes. */
const runningSends = new Set<ChatOutbound["request"]>();
type AttemptListener = (sent?: ChatMessage) => void;
const attemptListeners = new Map<string, Set<AttemptListener>>();
let staged: ChatDraftAttachment | undefined;
let activeCommunity = "";

function clearPhotoPreviews() {
  for (const value of [...attachments.values(), ...incoming.values(), ...[...outbound.values()].map(({ attachment }) => attachment)]) releaseAttachment(value);
}

const resetListeners = new Set<() => void>();

/** Lets other chat state (such as the direct-message inbox) clear itself when the community or the session changes. */
export function onChatScopeReset(listener: () => void) {
  resetListeners.add(listener);
}

export function enterChatCommunity(communityId: string | undefined) {
  if (activeCommunity && activeCommunity !== communityId) {
    resetListeners.forEach((listener) => listener());
    drafts.clear();
    replies.clear();
    clearPhotoPreviews();
    attachments.clear();
    incoming.clear();
    outbound.clear();
    staged = undefined;
  }
  activeCommunity = communityId ?? "";
}

export function isActiveChatCommunity(communityId: string) {
  return activeCommunity === communityId;
}

export function chatDraft(key: string) {
  return drafts.get(key) ?? "";
}

export function saveChatDraft(key: string, value: string) {
  drafts.set(key, value);
}

export function chatReply(key: string) {
  return replies.get(key);
}

export function saveChatReply(key: string, value: ChatMessage | undefined) {
  if (value) replies.set(key, value);
  else replies.delete(key);
  attemptListeners.get(key)?.forEach((listener) => listener());
}

export function chatOutbound(key: string) {
  return outbound.get(key);
}

function stage(communityId: string, attachment: ChatDraftAttachment) {
  enterChatCommunity(communityId);
  staged = attachment;
}

export function stageChatMeetup(communityId: string, meetup: MeetupShareDraft) {
  stage(communityId, { kind: "meetup", meetup });
}

export function stageChatThread(communityId: string, thread: { id: string; title: string }) {
  stage(communityId, { kind: "thread", thread });
}

export function takeChatAttachment(communityId: string) {
  if (!isActiveChatCommunity(communityId)) return undefined;
  const attachment = staged;
  staged = undefined;
  return attachment;
}

export function chatAttachment(key: string) {
  return attachments.get(key);
}

export function saveChatAttachment(key: string, attachment: ChatDraftAttachment | undefined) {
  if (attachment) attachments.set(key, attachment);
  else attachments.delete(key);
}

export function chatIncoming(key: string) {
  return incoming.get(key);
}

export function saveChatIncoming(key: string, attachment: ChatDraftAttachment | undefined) {
  if (attachment) incoming.set(key, attachment);
  else incoming.delete(key);
}

/** `sent` is the message the server has for it, for the view that shows the conversation now. */
export function saveChatOutbound(key: string, value: ChatOutbound | undefined, sent?: ChatMessage) {
  if (value) outbound.set(key, value);
  else outbound.delete(key);
  attemptListeners.get(key)?.forEach((listener) => listener(sent));
}

/** Keeps a send within reach of signing out until the returned function is called. */
export function trackChatSend(request: ChatOutbound["request"]) {
  runningSends.add(request);
  return () => { runningSends.delete(request); };
}

export function subscribeChatAttempt(key: string, listener: AttemptListener) {
  const listeners = attemptListeners.get(key) ?? new Set<AttemptListener>();
  listeners.add(listener);
  attemptListeners.set(key, listeners);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) attemptListeners.delete(key);
  };
}

/** For signing out: nothing goes on in the member's name after it. */
export function clearChatDrafts() {
  runningSends.forEach((request) => request.cancel());
  runningSends.clear();
  resetListeners.forEach((listener) => listener());
  drafts.clear();
  replies.clear();
  clearPhotoPreviews();
  attachments.clear();
  incoming.clear();
  outbound.clear();
  staged = undefined;
  activeCommunity = "";
}
