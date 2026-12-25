import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import type { ChatMessage } from "@folkstead/contracts/chat";

const prefersReducedMotion = () => typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

type Anchor = { id?: string; offset: number };

/**
 * Scroll behavior of a chat timeline, after Virtue Crew's `useChatScroll`.
 *
 * The timeline follows the latest message while the reader is within 2 px of the bottom and nothing newer is left to
 * load. One new message while following scrolls smoothly (instantly under reduced motion); a reader who scrolls up, or
 * who is at the end of a window that stops short of the newest message, does not follow and keeps their place when
 * messages arrive, load, or resize. Attach `timeline` to the scrolling element and `content` to its single child, spread
 * `handlers` on the scroller, and call `captureAnchor()` just before every change to the rendered messages.
 *
 * With `newestFirst` the latest message is at the top. It opens there, and `following` says the reader is there, but
 * an arrival never moves them: it joins above what they see. Only the member's own post takes them to the top.
 */
export function useChatScroll({ newestFirst, messages, pending, contextMessageId, firstUnreadSequence, hasNewer, loadNewer }: {
  newestFirst: boolean;
  messages: ChatMessage[];
  /** Anything else rendered at the latest end of the timeline (for example an unsent message); a change re-pins that end. */
  pending: unknown;
  contextMessageId: string | undefined;
  firstUnreadSequence: number | null;
  /** True while messages newer than the loaded window exist. */
  hasNewer: () => boolean;
  /** Answers whether it reached the newest message. A later load takes the place of the one under way. */
  loadNewer: () => Promise<boolean>;
}) {
  const timeline = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [following, setFollowing] = useState(true);
  const [jumpRequest, setJumpRequest] = useState(0);
  const follow = useRef(true);
  const mounted = useRef(true);
  const smoothTarget = useRef<number | null>(null);
  const lastScroll = useRef<{ top: number; height: number; viewport: number }>();
  const viewAnchor = useRef<{ id: string; offset: number }>();
  const pendingAnchor = useRef<Anchor & { bottom: boolean; atEnd: boolean }>();
  const previousMessages = useRef(messages);
  const previousPending = useRef(pending);
  const positioned = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  function followLatest(value: boolean) {
    follow.current = value;
    // Newest first, only the place on screen says whether the reader is at the latest post.
    if (value || !newestFirst) setFollowing(value);
  }

  const atLatest = (host: HTMLElement) => (newestFirst ? host.scrollTop : host.scrollHeight - host.clientHeight - host.scrollTop) <= 2;

  /** After the reader or a change moved the timeline: whether they are at the latest message, not just the last one loaded. */
  function noticePlace(host: HTMLElement) {
    const latest = atLatest(host) && (newestFirst || !hasNewer());
    follow.current = !newestFirst && latest;
    setFollowing(latest);
  }

  /** What stays still in a row: its body, because the name line above that comes and goes as the row joins or leaves a group. */
  const steady = (row: HTMLElement) => row.querySelector<HTMLElement>(".chat-message-body") ?? row;

  function firstVisible(host: HTMLElement): Anchor {
    const hostTop = host.getBoundingClientRect().top;
    const first = [...host.querySelectorAll<HTMLElement>("article[id]")].find((row) => row.getBoundingClientRect().bottom > hostTop);
    return first ? { id: first.id, offset: steady(first).getBoundingClientRect().top - hostTop } : { offset: 0 };
  }

  function rememberView(host: HTMLElement) {
    const { id, offset } = firstVisible(host);
    viewAnchor.current = id === undefined ? undefined : { id, offset };
  }

  function recordScroll(host: HTMLElement) {
    lastScroll.current = { top: host.scrollTop, height: host.scrollHeight, viewport: host.clientHeight };
  }

  function scrollToLatest(host: HTMLElement, smooth = false) {
    smoothTarget.current = null;
    if (newestFirst) {
      host.scrollTop = 0;
      recordScroll(host);
      return;
    }
    const bottom = host.scrollHeight - host.clientHeight;
    if (smooth && bottom - host.scrollTop > 2 && !prefersReducedMotion()) {
      smoothTarget.current = bottom;
      host.scrollTo({ top: bottom, behavior: "smooth" });
    } else {
      host.scrollTop = host.scrollHeight;
    }
    recordScroll(host);
  }

  function restoreOffset(host: HTMLElement, anchor: Anchor) {
    smoothTarget.current = null;
    const row = anchor.id === undefined ? null : document.getElementById(anchor.id);
    if (row) host.scrollTop += steady(row).getBoundingClientRect().top - host.getBoundingClientRect().top - anchor.offset;
    recordScroll(host);
  }

  /** The viewport or content changed size: keep the latest end pinned while following, else keep the first visible message steady. */
  function settle(host: HTMLElement) {
    if (follow.current) scrollToLatest(host);
    else if (viewAnchor.current) restoreOffset(host, viewAnchor.current);
    else recordScroll(host);
  }

  /** Remember where the reader is, so the next change to the messages keeps that place (or the latest end, while following). */
  function captureAnchor() {
    const host = timeline.current;
    if (!host) return;
    pendingAnchor.current = { ...firstVisible(host), bottom: follow.current, atEnd: atLatest(host) };
  }

  // The first position: a linked message or the first unread message centered, otherwise the latest end. Newest first opens at the top, where the unread posts are.
  useLayoutEffect(() => {
    if (positioned.current) return;
    positioned.current = true;
    const host = timeline.current;
    const target = contextMessageId
      ? document.getElementById("message-" + contextMessageId)
      : newestFirst || firstUnreadSequence === null ? null : host?.querySelector<HTMLElement>(`[data-sequence="${firstUnreadSequence}"]`);
    if (target && "scrollIntoView" in target) {
      target.scrollIntoView({ block: "center", behavior: "instant" });
      if (contextMessageId) target.focus({ preventScroll: true });
    } else if (host) host.scrollTop = newestFirst ? 0 : host.scrollHeight;
    if (host) {
      noticePlace(host);
      recordScroll(host);
      rememberView(host);
    }
  }, [contextMessageId, firstUnreadSequence]);

  useLayoutEffect(() => {
    const before = previousMessages.current;
    previousMessages.current = messages;
    // Their own message can grow as it fails or is sent, so a reader at the end still sees all of it.
    const ownChanged = !newestFirst && pending !== previousPending.current;
    previousPending.current = pending;
    const anchor = pendingAnchor.current;
    const host = timeline.current;
    // Short of the newest message, sending goes to the bottom once. From there the reader keeps their place.
    const release = () => { if (!newestFirst && hasNewer()) followLatest(false); };
    if (!anchor || !host) {
      release();
      return;
    }
    pendingAnchor.current = undefined;
    if (anchor.bottom || (ownChanged && anchor.atEnd)) {
      const oneNew = messages.length === before.length + 1 && messages.at(-1)?.id !== before.at(-1)?.id;
      scrollToLatest(host, oneNew && !hasNewer());
    } else {
      restoreOffset(host, anchor);
      // Content that doesn't overflow leaves the reader at the latest end, so they are still following.
      if (newestFirst || atLatest(host)) noticePlace(host);
    }
    // Newest first, the top is held only until the member's own post is in place.
    if (newestFirst && !pending) follow.current = false;
    release();
    rememberView(host);
  }, [messages, pending]);

  // Runs after any newer window loaded by the jump has rendered.
  useLayoutEffect(() => {
    const host = timeline.current;
    if (!jumpRequest || !host) return;
    scrollToLatest(host);
    if (newestFirst) follow.current = false;
    // The scroll event that follows finds nothing new, so the new place is remembered here.
    rememberView(host);
    host.focus({ preventScroll: true });
  }, [jumpRequest]);

  useLayoutEffect(() => {
    const host = timeline.current;
    if (!host || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      const previous = lastScroll.current;
      if (host.scrollHeight !== previous?.height || host.clientHeight !== previous.viewport) settle(host);
    });
    observer.observe(host);
    if (content.current) observer.observe(content.current);
    return () => observer.disconnect();
  }, []);

  function interruptSmooth(host: HTMLElement) {
    if (smoothTarget.current === null) return;
    smoothTarget.current = null;
    host.scrollTo({ top: host.scrollTop, behavior: "instant" });
    followLatest(false);
  }

  /** Load any newer window, then go to the latest end and resume following. Only the last jump asked for moves the reader. */
  async function jumpToLatest() {
    const arrived = await loadNewer();
    if (!mounted.current || !arrived) return;
    followLatest(true);
    setJumpRequest((count) => count + 1);
  }

  const handlers = {
    onScroll() {
      const host = timeline.current;
      if (!host) return;
      const previous = lastScroll.current;
      const { scrollTop: top, scrollHeight: height, clientHeight: viewport } = host;
      // A reflow, or a scroll we just restored, is not a change in reading intent.
      if (!previous || height !== previous.height || viewport !== previous.viewport) {
        settle(host);
        return;
      }
      if (top === previous.top) return;
      recordScroll(host);
      if (smoothTarget.current === null) noticePlace(host);
      else if (top < previous.top) interruptSmooth(host);
      else if (top >= smoothTarget.current - 2) smoothTarget.current = null;
      rememberView(host);
    },
    onWheel(event: { deltaY: number }) {
      if (event.deltaY < 0 && timeline.current) interruptSmooth(timeline.current);
    },
    onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
      const host = event.currentTarget;
      if (event.target !== host) return;
      if (event.key === "ArrowUp" || event.key === "PageUp") interruptSmooth(host);
      if (event.key === (newestFirst ? "Home" : "End")) {
        event.preventDefault();
        void jumpToLatest();
      } else if (event.key === "Home" || event.key === "End") {
        event.preventDefault();
        host.scrollTop = newestFirst ? host.scrollHeight : 0;
        noticePlace(host);
        recordScroll(host);
        rememberView(host);
      }
    },
  };

  /** The message at the top of the view. */
  function visibleMessageId() {
    return timeline.current ? firstVisible(timeline.current).id?.replace(/^message-/, "") : undefined;
  }

  return { timeline, content, following, followLatest, isFollowing: () => follow.current, captureAnchor, jumpToLatest, visibleMessageId, handlers };
}
