import { useSyncExternalStore } from "react";
import { useEffect } from "react";
import type { Community } from "@folkstead/contracts/community";
import { hasFeature } from "@folkstead/contracts/features";
import { directConversationListSchema, directEventSchema, directUnreadSummarySchema } from "#direct-messages/contracts";
import type { DirectConversation } from "#direct-messages/contracts";
import { api, communityPath, openEventStream, rememberCount } from "#platform/web";
import { onChatScopeReset } from "#messaging/web";

/**
 * The member's direct-message list and unread total for one community, shared by the Chat rail, the phone list,
 * the Chat navigation badge, and open conversations. One live stream feeds it, and only while a Chat page holds it.
 */
export type DirectInbox = {
  status: "idle" | "loading" | "ready" | "error";
  items: readonly DirectConversation[];
  /** Unread messages across unmuted conversations, or null until it has been read. */
  unread: number | null;
};

export type DirectWakeup = "open" | { conversationId: string | null };

const idle: DirectInbox = { status: "idle", items: [], unread: null };
const maxPages = 10;
const entries = new Map<string, DirectInbox>();
const listeners = new Set<() => void>();
const wakeups = new Map<string, Set<(event: DirectWakeup) => void>>();
const flights = new Map<string, { running: boolean; again: boolean }>();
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

/** Reads every page of the member's conversations and the unread total. Overlapping calls collapse into one rerun. */
export async function loadDirectInbox(communityId: string) {
  const scope = generation;
  const key = scope + ":" + communityId;
  const flight = flights.get(key) ?? { running: false, again: false };
  flights.set(key, flight);
  if (flight.running) {
    flight.again = true;
    return;
  }
  flight.running = true;
  try {
    do {
      flight.again = false;
      if (directInbox(communityId).status === "idle") set(communityId, { status: "loading" });
      try {
        const items: DirectConversation[] = [];
        let cursor: string | null = null;
        for (let page = 0; page < maxPages; page++) {
          const query: string = cursor ? "?limit=50&cursor=" + encodeURIComponent(cursor) : "?limit=50";
          const result = await api(path(communityId) + query, directConversationListSchema, { cache: "no-store" });
          items.push(...result.items);
          cursor = result.nextCursor;
          if (!cursor) break;
        }
        const summary = await api(path(communityId) + "/summary", directUnreadSummarySchema, { cache: "no-store" });
        if (scope === generation) {
          rememberCount("direct-conversations", communityId, items.length);
          set(communityId, { status: "ready", items, unread: summary.unread });
        }
      } catch {
        if (scope === generation && directInbox(communityId).status !== "ready") set(communityId, { status: "error" });
      }
    } while (flight.again && scope === generation);
  } finally {
    flights.delete(key);
  }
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
  const online = () => { connect(); refresh(); };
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

/** Direct Messages off makes no request and opens no stream: the inbox is never retained. */
export function useLiveDirectInbox(community: Pick<Community, "id" | "features">) {
  const on = hasFeature(community, "direct-messages");
  useEffect(() => on ? retainDirectInbox(community.id) : undefined, [community.id, on]);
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
  flights.clear();
  for (const [communityId, hold] of holds) {
    if (hold.count > 0) {
      void loadDirectInbox(communityId);
    } else {
      // Nobody is using this stream any more, and its list belongs to the scope that just ended.
      if (hold.timer) clearTimeout(hold.timer);
      hold.close();
      holds.delete(communityId);
    }
  }
  // A reset can happen while another component renders, so subscribers hear about it afterwards.
  queueMicrotask(() => listeners.forEach((listener) => listener()));
});
