import type { ChatMessage } from "../../../../../libs/contracts/src/chat";

const drafts = new Map<string, string>();
const replies = new Map<string, ChatMessage>();
const outbound = new Map<string, { body: string; quoteMessageId?: string; key: string; status: "sending" | "failed" }>();
const attemptListeners = new Map<string, Set<() => void>>();
let activeCommunity = "";
let generation = 0;

export function enterChatCommunity(communityId: string | undefined) {
  if (activeCommunity && activeCommunity !== communityId) {
    drafts.clear();
    replies.clear();
    outbound.clear();
    generation++;
  }
  activeCommunity = communityId ?? "";
}

export function isActiveChatCommunity(communityId: string) {
  return activeCommunity === communityId;
}

export function chatScopeGeneration() {
  return generation;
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

export function saveChatOutbound(key: string, value: ReturnType<typeof chatOutbound>) {
  if (value) outbound.set(key, value);
  else outbound.delete(key);
  attemptListeners.get(key)?.forEach((listener) => listener());
}

export function subscribeChatAttempt(key: string, listener: () => void) {
  const listeners = attemptListeners.get(key) ?? new Set<() => void>();
  listeners.add(listener);
  attemptListeners.set(key, listeners);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) attemptListeners.delete(key);
  };
}

export function clearChatDrafts() {
  drafts.clear();
  replies.clear();
  outbound.clear();
  activeCommunity = "";
  generation++;
}
