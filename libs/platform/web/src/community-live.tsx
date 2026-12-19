import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { communityLiveEventSchema, communityLiveTopicSchema } from "@folkstead/contracts/community-live";
import type { CommunityLiveTopic } from "@folkstead/contracts/community-live";
import { communityPath } from "./api";
import { openEventStream } from "./native";

const settleMs = 250;
const jitterMs = 250;
const firstRetryMs = 5_000;
const lastRetryMs = 60_000;
/** `EventSource.CLOSED`: the server refused the stream, so the browser will not try it again by itself. */
const refused = 2;

type Listeners = Map<CommunityLiveTopic, Set<() => void>>;
const LiveContext = createContext<Listeners | undefined>(undefined);

function readTopic(event: Event) {
  if (!(event instanceof MessageEvent) || typeof event.data !== "string") return null;
  try {
    return communityLiveEventSchema.safeParse(JSON.parse(event.data)).data?.topic ?? null;
  } catch {
    return null;
  }
}

/**
 * Holds one community's live stream while the tab is visible. A hidden tab closes it, because a browser allows only a few
 * connections to one site over HTTP/1.1 and Chat holds some of them. Whatever could have been missed while it was closed is
 * made up by waking every topic each time it opens.
 */
function openLiveStream(communityId: string, wake: (topic: CommunityLiveTopic) => void) {
  if (typeof EventSource === "undefined") return () => undefined;
  let stream: EventSource | undefined;
  let retry: number | undefined;
  let retryMs = firstRetryMs;
  const wakeAll = () => { communityLiveTopicSchema.options.forEach(wake); };
  function close() {
    window.clearTimeout(retry);
    stream?.close();
    stream = undefined;
  }
  function connect() {
    close();
    const opened = openEventStream(communityPath(communityId) + "/events");
    stream = opened;
    opened.addEventListener("wakeup", (event) => {
      const topic = readTopic(event);
      if (topic) wake(topic);
    });
    opened.addEventListener("open", () => {
      retryMs = firstRetryMs;
      wakeAll();
    });
    opened.addEventListener("error", () => {
      if (stream !== opened || opened.readyState !== refused) return;
      // The open page asks the API, whose answer says why: another account, lost access, or a server that is away.
      if (retryMs === firstRetryMs) wakeAll();
      retry = window.setTimeout(connect, retryMs);
      retryMs = Math.min(retryMs * 2, lastRetryMs);
    });
  }
  function reconnect() {
    if (document.visibilityState !== "visible") {
      close();
      return;
    }
    retryMs = firstRetryMs;
    connect();
    wakeAll();
  }
  if (document.visibilityState === "visible") connect();
  document.addEventListener("visibilitychange", reconnect);
  window.addEventListener("online", reconnect);
  return () => {
    document.removeEventListener("visibilitychange", reconnect);
    window.removeEventListener("online", reconnect);
    close();
  };
}

/** Opens the community's one live stream for this tab and shares it with the pages inside. Switching or leaving closes it. */
export function CommunityLiveProvider({ communityId, children }: { communityId: string; children: ReactNode }) {
  const [listeners] = useState<Listeners>(() => new Map());
  useEffect(() => openLiveStream(communityId, (topic) => {
    listeners.get(topic)?.forEach((listener) => listener());
  }), [communityId, listeners]);
  return <LiveContext.Provider value={listeners}>{children}</LiveContext.Provider>;
}

/**
 * Runs `onEvent` soon after something under the topic may have changed, through the stream the community frame already
 * holds. Changes close together run it once, at a slightly different moment in each tab so members do not all ask at once.
 * It never runs in a hidden tab; showing the tab again wakes every topic. Outside a community frame it does nothing.
 */
export function useCommunityLiveTopic(topic: CommunityLiveTopic, onEvent: () => void) {
  const listeners = useContext(LiveContext);
  const latest = useRef(onEvent);
  useEffect(() => { latest.current = onEvent; });
  useEffect(() => {
    if (!listeners) return;
    let timer: number | undefined;
    const listener = () => {
      timer ??= window.setTimeout(() => {
        timer = undefined;
        if (document.visibilityState === "visible") latest.current();
      }, settleMs + Math.random() * jitterMs);
    };
    const group = listeners.get(topic) ?? new Set();
    group.add(listener);
    listeners.set(topic, group);
    return () => {
      group.delete(listener);
      window.clearTimeout(timer);
    };
  }, [listeners, topic]);
}
