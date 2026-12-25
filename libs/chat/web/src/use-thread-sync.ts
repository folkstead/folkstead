import { useEffect, useRef, useState } from "react";
import type { MutableRefObject } from "react";
import type { ChatMessage, ChatPage } from "@folkstead/contracts/chat";
import { api } from "#platform/web";
import type { ThreadSource } from "./chat";
import { mergeMessages, newerMessage } from "./thread-messages";

/**
 * What the sync needs from the timeline and the read position. `ChatThread` fills it in after `useChatScroll` and
 * `useReadPosition`, which themselves need the sync's messages; the sync reads it only from effects and callbacks.
 */
export type ThreadSyncLinks = {
  /** Remembers the reader's place; called just before every change to the messages. */
  captureAnchor: () => void;
  followLatest: (value: boolean) => void;
  timeline: () => HTMLElement | null;
  /** The message at the top of the view. */
  visibleMessageId: () => string | undefined;
  /** Raises the read position to a sequence the server reported. */
  raiseRead: (sequence: number) => void;
  refreshRead: () => Promise<void>;
  advanceRead: () => Promise<void>;
};

/**
 * The messages of one thread and how they stay current: the newest version of each message, the change cursor, older and
 * newer pages, catch-up, reloading the window after a reset, and the live connection with its focus, online, and
 * visibility handlers.
 */
export function useThreadSync({ source, initial, contextMessageId, links }: {
  source: ThreadSource;
  initial: ChatPage;
  contextMessageId: string | undefined;
  links: MutableRefObject<ThreadSyncLinks | undefined>;
}) {
  const base = source.base;
  const [messages, setMessages] = useState(initial.items);
  const [olderPending, setOlderPending] = useState(false);
  const [newerPending, setNewerPending] = useState(false);
  const [hasOlder, setHasOlder] = useState(initial.hasOlder);
  const [hasNewer, setHasNewer] = useState(initial.hasNewer);
  const [cursor, setCursor] = useState(initial.changeCursor);
  const [catchupError, setCatchupError] = useState("");
  const [pinRefresh, setPinRefresh] = useState(0);
  const mounted = useRef(true);
  const catching = useRef(false);
  const catchAgain = useRef(false);
  const cursorRef = useRef(cursor);
  const hasNewerRef = useRef(hasNewer);
  const messagesRef = useRef(messages);
  /** Where the loaded window ends, while the viewer's own later message is shown past newer ones that are not loaded. */
  const gapStart = useRef<number>();
  const contextRef = useRef(contextMessageId);
  const reads = useRef(new AbortController());
  const catchUpRef = useRef<() => Promise<void>>(() => Promise.resolve());
  const connectRef = useRef(source.connect);
  connectRef.current = source.connect;
  const quoteSources = useRef(new Map<string, ChatMessage>());
  const known = useRef(new Map(initial.items.map((message) => [message.id, message])));
  cursorRef.current = cursor;
  hasNewerRef.current = hasNewer;
  messagesRef.current = messages;
  contextRef.current = contextMessageId;
  const captureAnchor = () => { links.current?.captureAnchor(); };

  useEffect(() => {
    mounted.current = true;
    reads.current = new AbortController();
    return () => { mounted.current = false; reads.current.abort(); };
  }, [base]);
  useEffect(() => {
    remember(initial.items);
    const oldest = messagesRef.current[0]?.sequence;
    const newest = windowEnd();
    const first = initial.items[0]?.sequence;
    const last = initial.items.at(-1)?.sequence;
    // A fresh newest page can start past the end of what is loaded. The reader keeps their window, with newer posts to load.
    const gap = source.newestFirst && initial.hasOlder && newest !== undefined && first !== undefined && first > newest;
    // A page's flags describe its own ends, and a linked post's page can stop short of what the reader has loaded. "More"
    // counts only when the page reaches that end. "Nothing more" also holds from further in, except that a page older than
    // the changes already caught up may predate newer messages that were held back.
    if (!gap) {
      updateMessages((current) => safeMerge(current, initial.items));
      if (!initial.hasOlder || oldest === undefined || first === undefined || first <= oldest) setHasOlder(initial.hasOlder);
    }
    if (gap) noteNewer(true);
    else if (initial.hasNewer ? newest === undefined || last === undefined || last >= newest
      : initial.changeCursor >= cursorRef.current) noteNewer(initial.hasNewer);
    // A bounded snapshot cannot account for missed changes to retained history.
    if (initial.changeCursor > cursorRef.current) void catchUpRef.current();
  }, [initial]);

  function remember(incoming: ChatMessage[]) {
    for (const message of incoming) {
      known.current.set(message.id, newerMessage(known.current.get(message.id), message));
    }
  }

  /** Merges messages without letting an older copy replace a newer version already seen. */
  function safeMerge(current: ChatMessage[], incoming: ChatMessage[]) {
    remember(incoming);
    const protectedIncoming = incoming.map((message) => known.current.get(message.id) ?? message);
    return mergeMessages(current, protectedIncoming, quoteSources.current);
  }

  /** Captures the scroll anchor, then replaces the messages with `update(current)`. */
  function updateMessages(update: (current: ChatMessage[]) => ChatMessage[]) {
    captureAnchor();
    setMessages((current) => {
      const next = update(current);
      messagesRef.current = next;
      return next;
    });
  }

  /** The last sequence loaded without a gap before it. */
  function windowEnd() {
    return gapStart.current ?? messagesRef.current.at(-1)?.sequence;
  }

  function noteNewer(more: boolean) {
    hasNewerRef.current = more;
    if (!more) gapStart.current = undefined;
    setHasNewer(more);
  }

  /** Shows a message the viewer just sent. Past newer messages that are not loaded, loading still starts before those. */
  function addSent(message: ChatMessage) {
    if (hasNewerRef.current) gapStart.current ??= messagesRef.current.at(-1)?.sequence;
    updateMessages((current) => safeMerge(current, [message]));
    // Newest first, the missing posts would sit unmarked right under this one.
    if (hasNewerRef.current && source.newestFirst) void loadNewer();
  }

  function refreshPins() {
    setPinRefresh((value) => value + 1);
  }

  async function reloadWindow() {
    const firstId = () => links.current?.timeline()?.querySelector<HTMLElement>("article[id]")?.id.replace(/^message-/, "");
    const around = contextRef.current ?? (source.newestFirst ? links.current?.visibleMessageId() : firstId());
    const query = around ? "?around=" + encodeURIComponent(around) : source.newestFirst ? "?newest=true" : "";
    const page = await api(base + "/messages" + query, source.parse.page, { signal: reads.current.signal });
    if (!mounted.current) return;
    captureAnchor();
    remember(page.items);
    cursorRef.current = page.changeCursor;
    setCursor(page.changeCursor);
    const next = safeMerge([], page.items);
    setMessages(next);
    messagesRef.current = next;
    gapStart.current = undefined;
    noteNewer(page.hasNewer);
    setHasOlder(page.hasOlder);
    links.current?.raiseRead(page.readSequence);
    refreshPins();
  }

  async function catchUp() {
    if (catching.current) {
      catchAgain.current = true;
      return;
    }
    catching.current = true;
    setCatchupError("");
    let after = cursorRef.current;
    let through: number | undefined;
    try {
      do {
        const query = new URLSearchParams({ after: String(after) });
        if (through !== undefined) query.set("through", String(through));
        const page = await api(base + "/changes?" + query.toString(), source.parse.changes, { signal: reads.current.signal });
        through = page.capturedCursor;
        if (!mounted.current) return;
        if (page.resetRequired) {
          await reloadWindow();
          return;
        }
        const changes = page.changes;
        if (changes.some((change) => change.kind === "pin-updated" || change.kind === "edited" || change.kind === "removed")) refreshPins();
        remember(changes.map((change) => change.message));
        // Arrivals join the window when it reaches the newest message. Short of that they stay out until the rest loads.
        const hadGap = hasNewerRef.current;
        updateMessages((current) => {
          const allowed = new Set(current.map((message) => message.id));
          for (const change of changes) if (
            change.kind === "created" && !hadGap && change.message.sequence > (current.at(-1)?.sequence ?? 0)
          ) allowed.add(change.message.id);
          return safeMerge(current, changes.map((change) => change.message)).filter((message) => allowed.has(message.id));
        });
        after = page.nextCursor;
        cursorRef.current = after;
        setCursor(after);
        if (!page.hasMore) break;
      } while (mounted.current);
    } catch (error) {
      if (mounted.current && !(error instanceof DOMException && error.name === "AbortError")) setCatchupError("We couldn’t catch up. Try again.");
    } finally {
      catching.current = false;
      if (catchAgain.current && mounted.current) {
        catchAgain.current = false;
        void catchUp();
      }
    }
  }
  catchUpRef.current = catchUp;

  useEffect(() => {
    let close: (() => void) | undefined;
    let pinRecheck: ReturnType<typeof setTimeout> | undefined;
    const readAgain = () => { void links.current?.refreshRead().then(() => links.current?.advanceRead()); };
    const wake = () => { void catchUpRef.current(); };
    const opened = () => { void catchUpRef.current(); readAgain(); };
    const failed = () => {
      if (!pinRecheck) pinRecheck = setTimeout(() => { pinRecheck = undefined; refreshPins(); }, 500);
    };
    const connect = () => {
      close?.();
      close = connectRef.current({ wake, opened, failed });
    };
    connect();
    const focus = () => { if (!contextRef.current) { void catchUpRef.current(); readAgain(); } };
    const online = () => {
      reads.current.abort();
      reads.current = new AbortController();
      connect();
      focus();
    };
    const visibility = () => { if (document.visibilityState === "visible") focus(); };
    window.addEventListener("focus", focus);
    window.addEventListener("online", online);
    document.addEventListener("visibilitychange", visibility);
    return () => { close?.(); if (pinRecheck) clearTimeout(pinRecheck); window.removeEventListener("focus", focus); window.removeEventListener("online", online); document.removeEventListener("visibilitychange", visibility); };
  }, [base, contextMessageId]);

  async function loadOlder() {
    const first = messages[0];
    if (!first) return;
    // The reader keeps their place instead of following new messages.
    links.current?.followLatest(false);
    setOlderPending(true);
    try {
      const page = await api(base + "/messages?" + new URLSearchParams({ beforeSequence: String(first.sequence) }).toString(), source.parse.page, { signal: reads.current.signal });
      if (!mounted.current) return;
      updateMessages((current) => safeMerge(current, page.items));
      setHasOlder(page.hasOlder);
    } catch (error) {
      if (mounted.current && !(error instanceof DOMException && error.name === "AbortError")) setCatchupError("We couldn’t load earlier messages. Try again.");
    } finally {
      if (mounted.current) setOlderPending(false);
    }
  }

  /** Loads the next newer page, or every one through the newest message. */
  async function loadNewer(pages: "one" | "all" = "all") {
    let after = windowEnd();
    if (after === undefined) return;
    if (pages === "one") {
      links.current?.followLatest(false);
      setNewerPending(true);
    }
    let more = true;
    try {
      while (more && mounted.current) {
        const page: ChatPage = await api(base + "/messages?" + new URLSearchParams({ afterSequence: String(after) }).toString(), source.parse.page, { signal: reads.current.signal });
        if (!mounted.current) return;
        updateMessages((current) => safeMerge(current, page.items));
        const newest = page.items.at(-1);
        if (newest) after = newest.sequence;
        if (gapStart.current !== undefined) gapStart.current = after;
        more = page.hasNewer && !!newest;
        noteNewer(more);
        if (pages === "one") break;
      }
    } catch (error) {
      if (mounted.current && !(error instanceof DOMException && error.name === "AbortError")) setCatchupError("We couldn’t load newer messages. Try again.");
    } finally {
      if (mounted.current) setNewerPending(false);
    }
  }

  return {
    messages, hasOlder, hasNewer, olderPending, newerPending, cursor, catchupError, pinRefresh,
    /** False once the thread unmounts or changes base. */
    mounted,
    /** Aborted on unmount and when the connection comes back online. */
    reads,
    /** The newest version seen of each message, by id. */
    known,
    currentMessages: () => messagesRef.current,
    hasNewerNow: () => hasNewerRef.current,
    safeMerge, updateMessages, addSent, refreshPins, catchUp, loadOlder, loadNewer,
  };
}
