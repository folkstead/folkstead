import { useSyncExternalStore } from "react";
import { useEffect } from "react";
import type { Community } from "@folkstead/contracts/community";
import { hasFeature } from "@folkstead/contracts/features";
import { directConversationListSchema, directEventSchema, directUnreadSummarySchema } from "#direct-messages/contracts";
import type { DirectConversation } from "#direct-messages/contracts";
import { api, communityPath, openEventStream, rememberCount } from "#platform/web";
import { onChatScopeReset } from "#messaging/web";
import { timedRequests, wasCancelled } from "./timed-requests";

/**
 * The member's direct-message list and unread total for one community, shared by the Chat rail, the phone list,
 * the Chat navigation badge, and open conversations. One live stream feeds it, and only while a Chat page holds it.
 */
export type DirectInbox = {
  status: "idle" | "loading" | "ready" | "error";
  items: readonly DirectConversation[];
  /** Unread messages across unmuted conversations, or null until it has been read. */
  unread: number | null;
  /** The member asked again after an error, and no answer has come yet. */
  retrying?: boolean;
};

export type DirectWakeup = "open" | { conversationId: string | null };

const idle: DirectInbox = { status: "idle", items: [], unread: null };
const maxPages = 10;
const entries = new Map<string, DirectInbox>();
const listeners = new Set<() => void>();
const wakeups = new Map<string, Set<(event: DirectWakeup) => void>>();
/** The read under way for each community. One that is no longer here changes nothing. */
const flights = new Map<string, { again: boolean; requests: ReturnType<typeof timedRequests> }>();
let generation = 0;

function set(communityId: string, patch: Partial<DirectInbox>) {
  entries.set(communityId, { ...(entries.get(communityId) ?? idle), ...patch });
  listeners.forEach((listener) => listener());
}

export function directInbox(communityId: string) {
  return entries.get(communityId) ?? idle;
}

function path(communityId: string) {
  return communityPath(communityId) + "/direct-messages";
}

/**
 * Reads every page of the member's conversations and the unread total. Overlapping calls collapse into one rerun. Each
 * request has a deadline, and one that hangs ends the read, so a rerun or the next call can bring what it did not.
 */
export async function loadDirectInbox(communityId: string) {
  const running = flights.get(communityId);
  if (running) {
    running.again = true;
    running.requests.cancelOverdue();
    return;
  }
  const flight = { again: false, requests: timedRequests() };
  const current = () => flights.get(communityId) === flight;
  flights.set(communityId, flight);
  try {
    do {
      flight.again = false;
      if (directInbox(communityId).status === "idle") set(communityId, { status: "loading" });
      try {
        const items: DirectConversation[] = [];
        let cursor: string | null = null;
        for (let page = 0; page < maxPages; page++) {
          const query: string = cursor ? "?limit=50&cursor=" + encodeURIComponent(cursor) : "?limit=50";
          const result = await flight.requests.ask(path(communityId) + query, directConversationListSchema, { cache: "no-store" });
          if (!current()) return;
          items.push(...result.items);
          cursor = result.nextCursor;
          if (!cursor) break;
        }
        const summary = await flight.requests.ask(path(communityId) + "/summary", directUnreadSummarySchema, { cache: "no-store" });
        if (current()) {
          rememberCount("direct-conversations", communityId, items.length);
          set(communityId, { status: "ready", items, unread: summary.unread, retrying: false });
        }
      } catch (error) {
        // A read cancelled to start over has not failed.
        const startsOver = flight.again && wasCancelled(error);
        if (current() && !startsOver && directInbox(communityId).status !== "ready") set(communityId, { status: "error", retrying: false });
      }
    } while (flight.again && current());
  } finally {
    if (current()) flights.delete(communityId);
  }
}

/** Reads again at once. A read that is under way can be hung, so a new one takes its place. */
function startOver(communityId: string) {
  const running = flights.get(communityId);
  void loadDirectInbox(communityId);
  running?.requests.cancel();
}

/** The member asks again after an error. */
export function retryDirectInbox(communityId: string) {
  set(communityId, { retrying: true });
  startOver(communityId);
}

/** Forgets the inbox and ends its read and its live updates, once Direct Messages is turned off. */
function dropDirectInbox(communityId: string) {
  endHold(communityId);
  const running = flights.get(communityId);
  flights.delete(communityId);
  running?.requests.cancel();
  if (entries.delete(communityId)) listeners.forEach((listener) => listener());
}

/** Reads only the unread total, for the Chat navigation badge. */
export async function refreshDirectUnread(communityId: string, signal?: AbortSignal) {
  const scope = generation;
  try {
    const summary = await api(path(communityId) + "/summary", directUnreadSummarySchema, { cache: "no-store", ...(signal ? { signal } : {}) });
    if (scope === generation && !signal?.aborted) set(communityId, { unread: summary.unread });
  } catch {
    // The badge keeps its last value; a failed read is not worth an error on every page.
  }
}

export function subscribeDirectWakeups(communityId: string, listener: (event: DirectWakeup) => void) {
  const group = wakeups.get(communityId) ?? new Set();
  group.add(listener);
  wakeups.set(communityId, group);
  return () => {
    group.delete(listener);
    if (!group.size) wakeups.delete(communityId);
  };
}

function emit(communityId: string, event: DirectWakeup) {
  wakeups.get(communityId)?.forEach((listener) => listener(event));
}

const holds = new Map<string, { count: number; close: () => void; timer?: ReturnType<typeof setTimeout> }>();

/** Closes the live updates now, without waiting for another Chat page to take them over. */
function endHold(communityId: string) {
  const hold = holds.get(communityId);
  if (!hold) return;
  clearTimeout(hold.timer);
  hold.close();
  holds.delete(communityId);
}

function openStream(communityId: string) {
  let events: EventSource | undefined;
  const connect = () => {
    events?.close();
    events = openEventStream(path(communityId) + "/events");
    events.addEventListener("wakeup", (event) => {
      let conversationId: string | null = null;
      if (event instanceof MessageEvent && typeof event.data === "string") {
        try {
          const parsed = directEventSchema.safeParse(JSON.parse(event.data));
          if (parsed.success) conversationId = parsed.data.conversationId;
        } catch {
          // An unreadable wakeup still means "something changed".
        }
      }
      void loadDirectInbox(communityId);
      emit(communityId, { conversationId });
    });
    events.addEventListener("open", () => {
      void loadDirectInbox(communityId);
      emit(communityId, "open");
    });
  };
  const refresh = () => { void loadDirectInbox(communityId); };
  const visibility = () => { if (document.visibilityState === "visible") refresh(); };
  const online = () => { connect(); startOver(communityId); };
  connect();
  window.addEventListener("focus", refresh);
  window.addEventListener("online", online);
  document.addEventListener("visibilitychange", visibility);
  return () => {
    events?.close();
    window.removeEventListener("focus", refresh);
    window.removeEventListener("online", online);
    document.removeEventListener("visibilitychange", visibility);
  };
}

/**
 * Keeps the inbox loaded and live while a Chat page is mounted. The stream closes shortly after the last Chat page
 * unmounts, so moving between Chat pages does not reopen it.
 */
export function retainDirectInbox(communityId: string) {
  let hold = holds.get(communityId);
  if (hold?.timer) clearTimeout(hold.timer);
  if (hold) {
    delete hold.timer;
    hold.count++;
  } else {
    hold = { count: 1, close: openStream(communityId) };
    holds.set(communityId, hold);
    void loadDirectInbox(communityId);
  }
  const current = hold;
  return () => {
    if (holds.get(communityId) !== current) return;
    current.count--;
    if (current.count > 0) return;
    current.timer = setTimeout(() => {
      if (holds.get(communityId) === current && current.count <= 0) {
        current.close();
        holds.delete(communityId);
      }
    }, 200);
  };
}

/** Direct Messages off makes no request and opens no stream: the inbox is never retained, and what it held is dropped. */
export function useLiveDirectInbox(community: Pick<Community, "id" | "features">) {
  const on = hasFeature(community, "direct-messages");
  useEffect(() => on ? retainDirectInbox(community.id) : dropDirectInbox(community.id), [community.id, on]);
}

export function useDirectInbox(communityId: string) {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }, () => directInbox(communityId));
}

onChatScopeReset(() => {
  generation++;
  entries.clear();
  const running = [...flights.values()];
  flights.clear();
  running.forEach(({ requests }) => requests.cancel());
  // The old scope can still have holds until React runs passive cleanup.
  for (const communityId of [...holds.keys()]) endHold(communityId);
  listeners.forEach((listener) => listener());
});
