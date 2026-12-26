import { useEffect, useRef, useState } from "react";
import type { MutableRefObject } from "react";
import type { ChatMessage, ChatPage } from "@folkstead/contracts/chat";
import type { ThreadSource } from "./chat";
import { mergeMessages, newerMessage } from "./thread-messages";
import { timedRequests, wasCancelled } from "./timed-requests";

/**
 * What the sync needs from the timeline and the read position. `ChatThread` fills it in after `useChatScroll` and
 * `useReadPosition`, which themselves need the sync's messages; the sync reads it only from effects and callbacks.
 */
export type ThreadSyncLinks = {
  /** Remembers the reader's place; called just before every change to the messages. */
  captureAnchor: () => void;
  followLatest: (value: boolean) => void;
  /** Whether the reader is at the latest message and moves with it. */
  isFollowing: () => boolean;
  /** The message at the top of the view. */
  visibleMessageId: () => string | undefined;
  /** Raises the read position to a sequence the server reported. */
  raiseRead: (sequence: number) => void;
  refreshRead: () => Promise<void>;
  advanceRead: () => Promise<void>;
};

const catchupFailed = "We couldn’t catch up. Try again.";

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
  /**
   * The load that failed: earlier messages, the next newer page, or everything through the newest. It stays until that
   * load starts again, what it asked for is no longer missing, or a reset replaces the window. Catch-up leaves it alone.
   */
  const [loadFailed, setLoadFailed] = useState<"older" | "newer" | "newest">();
  const [pinRefresh, setPinRefresh] = useState(0);
  const mounted = useRef(true);
  const catching = useRef(false);
  const catchAgain = useRef(false);
  /** What catch-up waits for, one request at a time. */
  const [asking] = useState(timedRequests);
  /** What the button for earlier messages waits for. */
  const [loadingOlder] = useState(timedRequests);
  /** What the button for newer messages, the jump, or the viewer's own announcement waits for: the latest of them. */
  const [loadingNewer] = useState(timedRequests);
  const newerRun = useRef<symbol>();
  /** The load under way for the viewer's own announcement. It finishes what the load it replaced was asked for. */
  const fill = useRef<Promise<boolean>>();
  const cursorRef = useRef(cursor);
  const hasOlderRef = useRef(hasOlder);
  const hasNewerRef = useRef(hasNewer);
  const messagesRef = useRef(messages);
  /**
   * Where the loaded window ends: nothing up to here is missing from it. Only the viewer's own sent messages are shown
   * past it. While `hasNewer` is false, catch-up brings everything after it. While it is true, `loadNewer` does.
   */
  const windowEnd = useRef(initial.items.at(-1)?.sequence ?? 0);
  /** The latest message the viewer sent here. */
  const lastSent = useRef(0);
  /** Counts replaced windows, so a page asked for before one is not joined to another. */
  const windows = useRef(0);
  const contextRef = useRef(contextMessageId);
  const reads = useRef(new AbortController());
  const catchUpRef = useRef<() => Promise<void>>(() => Promise.resolve());
  const connectRef = useRef(source.connect);
  connectRef.current = source.connect;
  const quoteSources = useRef(new Map<string, ChatMessage>());
  const known = useRef(new Map(initial.items.map((message) => [message.id, message])));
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
    const end = windowEnd.current;
    const start = messagesRef.current.find((message) => message.sequence <= end)?.sequence;
    const first = initial.items[0]?.sequence;
    const last = initial.items.at(-1)?.sequence;
    const newerChanges = initial.changeCursor > cursorRef.current;
    // A page older than the changes can still list what was taken away since, so it opens neither end.
    const outdated = initial.changeCursor < cursorRef.current;
    // When the window had reached the newest message, catch-up brings everything after it in order, however much that is.
    // In Announcements and around a linked message, a page that shows there is more leaves it for the reader to load.
    const catchesUp = newerChanges && !hasNewerRef.current && !source.newestFirst && !contextRef.current;
    // A fresh page can start past the loaded window or end before it. The reader keeps their window, and what is between
    // comes with catch-up or stays to load.
    const beyond = start !== undefined && first !== undefined && first > end && initial.hasOlder;
    const before = start !== undefined && last !== undefined && last < start && (initial.hasNewer || outdated);
    if (beyond) {
      if (!catchesUp && !outdated) noteNewer(true);
    } else if (before) {
      if (!outdated) noteOlder(true);
    } else {
      if (last !== undefined) windowEnd.current = Math.max(end, last);
      // A page's flags describe its own ends, and a linked post's page can stop short of what the reader has loaded. "More"
      // counts only when the page reaches that end. "Nothing more" also holds from further in, except that an outdated page
      // may predate newer messages that were held back.
      if (!initial.hasOlder || (!outdated && (start === undefined || first === undefined || first <= start))) noteOlder(initial.hasOlder);
      if (!outdated && (!initial.hasNewer || (!catchesUp && (last === undefined || last >= end)))) noteNewer(initial.hasNewer);
      updateMessages((current) => safeMerge(current, initial.items));
    }
    // A bounded snapshot cannot account for missed changes to retained history.
    if (newerChanges) void catchUpRef.current();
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

  function noteOlder(more: boolean) {
    hasOlderRef.current = more;
    setHasOlder(more);
    if (!more) clearLoadFailed("older");
  }

  /** Takes away the error from loading one end of the window, and leaves the other end's. */
  function clearLoadFailed(end: "older" | "newer") {
    setLoadFailed((failed) => (failed === "older") === (end === "older") ? undefined : failed);
  }

  /** Opens or closes the end of the window. Call it once `windowEnd` and the cursor are set, and before the messages change. */
  function noteNewer(more: boolean) {
    // The end of a window that stops short is not the latest message, so a reader there keeps their place.
    if (more && !hasNewerRef.current && !source.newestFirst) links.current?.followLatest(false);
    hasNewerRef.current = more;
    setHasNewer(more);
    if (more) return;
    clearLoadFailed("newer");
    fillBeforeSent();
  }

  /** Others can have written before the viewer's own message without a wakeup yet, and nothing else offers those. */
  function fillBeforeSent() {
    if (lastSent.current > windowEnd.current) void catchUpRef.current();
  }

  /** Shows a message the viewer just sent. The window ends before it until everything between them is loaded. */
  function addSent(message: ChatMessage) {
    lastSent.current = Math.max(lastSent.current, message.sequence);
    updateMessages((current) => safeMerge(current, [message]));
    if (hasNewerRef.current) {
      // Newest first, the missing posts would sit unmarked right under this one.
      if (source.newestFirst) fill.current = loadNewer();
    } else {
      if (message.sequence === windowEnd.current + 1) windowEnd.current = message.sequence;
      fillBeforeSent();
    }
  }

  function refreshPins() {
    setPinRefresh((value) => value + 1);
  }

  const ask: typeof asking.ask = (path, schema) => asking.ask(path, schema, { signal: reads.current.signal });

  async function reloadWindow() {
    const end = windowEnd.current;
    // A reader who has everything and is at the newest message goes on to it, in one step so they never stop short of it.
    const atNewest = () => !hasNewerRef.current && !contextRef.current && !!links.current?.isFollowing();
    let around = contextRef.current ?? links.current?.visibleMessageId();
    let page: ChatPage;
    let items: ChatMessage[];
    let hasNewer: boolean;
    let attempts = 0;
    for (;;) {
      const query = around ? "?around=" + encodeURIComponent(around) : source.newestFirst ? "?newest=true" : "";
      page = await ask(base + "/messages" + query, source.parse.page);
      items = [...page.items];
      hasNewer = page.hasNewer;
      while (hasNewer && atNewest() && mounted.current) {
        const next = await ask(base + "/messages?" + new URLSearchParams({ afterSequence: String(items.at(-1)?.sequence ?? 0) }).toString(), source.parse.page);
        items.push(...next.items);
        hasNewer = next.hasNewer && next.items.length > 0;
      }
      // Everyone else keeps their place, which can have moved out of what was loaded meanwhile.
      const place = links.current?.visibleMessageId();
      if (!mounted.current || !place || items.some((message) => message.id === place)) break;
      if (++attempts === 3) throw new Error("The reader kept moving while the messages loaded");
      around = place;
    }
    if (!mounted.current) return;
    windows.current += 1;
    setLoadFailed(undefined);
    // The first page's cursor: catch-up then also brings what changed in it while the others loaded.
    cursorRef.current = page.changeCursor;
    setCursor(page.changeCursor);
    const last = items.at(-1)?.sequence ?? 0;
    windowEnd.current = last;
    noteNewer(hasNewer);
    // The viewer's own message can be ahead of the window, or sent while this one was on its way.
    updateMessages((current) => safeMerge(current.filter((message) => message.isOwn && message.sequence > Math.max(end, last)), items));
    noteOlder(page.hasOlder);
    links.current?.raiseRead(page.readSequence);
    refreshPins();
  }

  async function catchUp() {
    if (catching.current) {
      catchAgain.current = true;
      asking.cancelOverdue();
      return;
    }
    catching.current = true;
    // This try can hang or fail as well, so its error and the retry stay in sight until it brings something.
    let after = cursorRef.current;
    let through: number | undefined;
    try {
      do {
        const query = new URLSearchParams({ after: String(after) });
        if (through !== undefined) query.set("through", String(through));
        const page = await ask(base + "/changes?" + query.toString(), source.parse.changes);
        through = page.capturedCursor;
        if (!mounted.current) return;
        if (page.resetRequired) {
          await reloadWindow();
          setCatchupError("");
          return;
        }
        const changes = page.changes;
        if (changes.some((change) => change.kind === "pin-updated" || change.kind === "edited" || change.kind === "removed")) refreshPins();
        remember(changes.map((change) => change.message));
        // Arrivals join the window when it reaches the newest message. Short of that they stay out until the rest loads.
        const arrivals = hasNewerRef.current ? [] : changes.filter((change) => change.kind === "created" && change.message.sequence > windowEnd.current);
        windowEnd.current = Math.max(windowEnd.current, ...arrivals.map((change) => change.message.sequence));
        updateMessages((current) => {
          const allowed = new Set([...current, ...arrivals.map((change) => change.message)].map((message) => message.id));
          return safeMerge(current, changes.map((change) => change.message)).filter((message) => allowed.has(message.id));
        });
        after = page.nextCursor;
        cursorRef.current = after;
        setCursor(after);
        setCatchupError("");
        if (!page.hasMore) break;
      } while (mounted.current);
    } catch (error) {
      if (mounted.current && !wasCancelled(error)) setCatchupError(catchupFailed);
    } finally {
      catching.current = false;
      if (catchAgain.current && mounted.current) {
        catchAgain.current = false;
        void catchUp();
      }
    }
  }
  catchUpRef.current = catchUp;

  /** The member asks again. A try that is already under way can be hung as well, so a new one takes its place. */
  function retryCatchUp() {
    setCatchupError("");
    asking.cancel();
    void catchUp();
  }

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
    const focus = () => {
      loadingOlder.timeOutOverdue();
      loadingNewer.timeOutOverdue();
      if (!contextRef.current) { void catchUpRef.current(); readAgain(); }
    };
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
    const window = windows.current;
    // The reader keeps their place instead of following new messages.
    links.current?.followLatest(false);
    setOlderPending(true);
    clearLoadFailed("older");
    try {
      const page = await loadingOlder.ask(base + "/messages?" + new URLSearchParams({ beforeSequence: String(first.sequence) }).toString(), source.parse.page, { signal: reads.current.signal });
      if (!mounted.current || window !== windows.current) return;
      updateMessages((current) => safeMerge(current, page.items));
      noteOlder(page.hasOlder);
    } catch (error) {
      // A window replaced meanwhile has its own beginning, which nobody has asked to go past, and a refreshed page can have
      // brought the first message.
      if (mounted.current && window === windows.current && hasOlderRef.current && !wasCancelled(error)) setLoadFailed("older");
    } finally {
      if (mounted.current) setOlderPending(false);
    }
  }

  /**
   * Loads the next newer page, or every one through the newest message. Answers whether it got there. A load takes the
   * place of the one under way, which from then on changes nothing. The viewer's own announcement is not a new request, so
   * a jump it replaced still gets there with it.
   */
  async function loadNewer(pages: "one" | "all" = "all") {
    const run = Symbol();
    newerRun.current = run;
    fill.current = undefined;
    loadingNewer.cancel();
    const current = () => mounted.current && newerRun.current === run;
    const replaced = () => newerRun.current !== run && fill.current !== undefined ? fill.current : false;
    if (pages === "one") links.current?.followLatest(false);
    setNewerPending(pages === "one");
    clearLoadFailed("newer");
    try {
      while (hasNewerRef.current) {
        const window = windows.current;
        const asked = cursorRef.current;
        const page = await loadingNewer.ask(base + "/messages?" + new URLSearchParams({ afterSequence: String(windowEnd.current) }).toString(), source.parse.page, { signal: reads.current.signal });
        if (!current()) return await replaced();
        if (window !== windows.current) continue;
        const newest = page.items.at(-1)?.sequence;
        if (newest !== undefined) windowEnd.current = Math.max(windowEnd.current, newest);
        // Catch-up may have held back a message newer than this page, so only a page as recent as the changes closes the end.
        // An older one is asked for again.
        if (!page.hasNewer && page.changeCursor >= cursorRef.current) noteNewer(false);
        updateMessages((current) => safeMerge(current, page.items));
        // The viewer's own announcement hides what is missing before it, so one page is not enough until that is loaded.
        const reached = pages === "one" && lastSent.current <= windowEnd.current;
        if (page.hasNewer && (newest === undefined || reached)) break;
        // Asking cannot help when the server is behind what it already said, as after restoring a backup.
        if (page.changeCursor < asked) break;
      }
      return !hasNewerRef.current;
    } catch (error) {
      // Catch-up or a refreshed page can have reached the newest message while this one hung.
      if (!current()) return await replaced();
      if (hasNewerRef.current && !wasCancelled(error)) setLoadFailed(pages === "one" ? "newer" : "newest");
      return false;
    } finally {
      if (current()) setNewerPending(false);
    }
  }

  return {
    messages, hasOlder, hasNewer, olderPending, newerPending, cursor, catchupError, loadFailed, pinRefresh,
    /** False once the thread unmounts or changes base. */
    mounted,
    /** Aborted on unmount and when the connection comes back online. */
    reads,
    /** The newest version seen of each message, by id. */
    known,
    currentMessages: () => messagesRef.current,
    hasNewerNow: () => hasNewerRef.current,
    safeMerge, updateMessages, addSent, refreshPins, catchUp, retryCatchUp, loadOlder, loadNewer,
  };
}
