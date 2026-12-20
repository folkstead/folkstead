import { useRouter } from "@tanstack/react-router";
import { createContext, useCallback, useEffect, useRef, useState } from "react";
import type { z } from "zod";
import { createOperationHeader } from "@folkstead/contracts/create-operation";
import { api, ApiError, jsonPost } from "./api";

export interface ActionStatus {
  message: string;
  fields: Record<string, string[]>;
}

const initialStatus: ActionStatus = { message: "", fields: {} };
export const NoticeContext = createContext<(notice: string) => void>(() => undefined);

export function useCreateOperation() {
  const attempt = useRef<{ payload: string; key: string }>();
  return {
    request(body: object, method = "POST", path = ""): RequestInit {
      const payload = JSON.stringify([method, path, body]);
      if (attempt.current?.payload !== payload) attempt.current = { payload, key: crypto.randomUUID() };
      const request = jsonPost(body);
      const headers = new Headers(request.headers);
      headers.set(createOperationHeader, attempt.current.key);
      return { ...request, method, headers };
    },
    complete() { attempt.current = undefined; },
  };
}

export function useAction() {
  const inFlight = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState(initialStatus);

  async function run(action: (isCurrent: () => boolean) => Promise<void>, failureMessage?: string) {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setStatus(initialStatus);
    try {
      await action(() => mounted.current);
    } catch (error) {
      setStatus({
        message: failureMessage ?? (error instanceof ApiError ? error.message : "Please try again."),
        fields: error instanceof ApiError ? error.fieldErrors : {},
      });
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  return { pending, status, setStatus, run };
}

/** The shell's save confirmation, which leaves after four seconds. An empty notice clears it at once. */
export function useNotice() {
  const [notice, setShown] = useState("");
  const timer = useRef(0);
  const setNotice = useCallback((next: string) => {
    // The confirmation before this one gives up its time here, not in an effect. An effect runs after the next
    // render, and a timer that came due before then would clear the confirmation that had just replaced it.
    window.clearTimeout(timer.current);
    setShown(next);
    if (next) timer.current = window.setTimeout(() => setShown(""), 4_000);
  }, []);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return { notice, setNotice };
}

export function formText(data: FormData, name: string) {
  const value = data.get(name);
  return typeof value === "string" ? value : "";
}

interface CursorPage<T> {
  items: T[];
  nextCursor: string | null;
}

export function useOlderPages<T extends { id: string }>(first: CursorPage<T>) {
  const [loaded, setLoaded] = useState<{ base: CursorPage<T>; older: CursorPage<T> }>();
  // Cursors belong to the first page that produced them, including requests still in flight.
  const older = loaded?.base === first ? loaded.older : undefined;
  return {
    items: older ? [...new Map([...first.items, ...older.items].map((item) => [item.id, item])).values()] : first.items,
    nextCursor: older ? older.nextCursor : first.nextCursor,
    reset: !!loaded && !older,
    append(next: CursorPage<T>) {
      setLoaded({ base: first, older: { ...next, items: [...(older?.items ?? []), ...next.items] } });
    },
  };
}

export function accessDenied(error: unknown) {
  return error instanceof ApiError && (error.status === 401 || error.status === 403 || error.status === 404);
}

interface RefreshOptions {
  failureMessage: string;
  // Replaces the default of marking the resource unavailable and revalidating the route.
  onDenied?: () => Promise<void>;
  // Keep the current object when a refresh returns identical JSON, so state keyed to it survives.
  keepEqual?: boolean;
  // False for a page that keeps up through its live topic alone, so coming back to the window never replaces what it holds.
  refreshOnFocus?: boolean;
  // Runs just before a refreshed snapshot is applied.
  beforeApply?: (outcome: { changed: boolean; manual: boolean }) => void;
}

// Route data plus a refreshable snapshot, revalidated on request and whenever the window regains focus. `follow` picks up a
// change made elsewhere.
export function useRefreshedResource<T>(initial: T, path: string, schema: z.ZodType<T>, options: RefreshOptions) {
  return useRefreshedRead(initial, path, (signal) => api(path, schema, { signal }), options);
}

/** `useRefreshedResource` for a page that needs more than one request. `path` names what `read` reads. */
export function useRefreshedRead<T>(initial: T, path: string, read: (signal: AbortSignal) => Promise<T>, options: RefreshOptions) {
  const router = useRouter();
  const [snapshot, setSnapshot] = useState<{ base: T; data: T }>();
  const [unavailable, setUnavailable] = useState(false);
  const seed = useRef(initial);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState("");
  const [updateWaiting, setUpdateWaiting] = useState(false);
  const mounted = useRef(false);
  const request = useRef<AbortController>();
  const running = useRef(false);
  const followRequest = useRef<AbortController>();
  const followNext = useRef<(fresh: T, shown: T) => boolean>();
  const data = snapshot?.base === initial ? snapshot.data : initial;
  const current = useRef(data);
  current.current = data;
  const settings = useRef(options);
  settings.current = options;
  const latestRead = useRef(read);
  latestRead.current = read;
  useEffect(() => {
    seed.current = initial;
    mounted.current = true;
    setUnavailable(false);
    setRefreshing(false);
    setRefreshError("");
    setUpdateWaiting(false);
    return () => {
      mounted.current = false;
      running.current = false;
      followNext.current = undefined;
      request.current?.abort();
      followRequest.current?.abort();
    };
  }, [initial, path]);

  async function denyAccess() {
    setUnavailable(true);
    await router.invalidate();
  }

  async function run(manual: boolean) {
    if (!mounted.current) return;
    const base = seed.current;
    request.current?.abort();
    followRequest.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    running.current = true;
    const isCurrent = () => mounted.current && !controller.signal.aborted;
    setRefreshing(true);
    setRefreshError("");
    try {
      const fresh = await latestRead.current(controller.signal);
      if (isCurrent()) {
        const changed = JSON.stringify(fresh) !== JSON.stringify(current.current);
        settings.current.beforeApply?.({ changed, manual });
        setSnapshot({ base, data: settings.current.keepEqual && !changed ? current.current : fresh });
        setUpdateWaiting(false);
      }
    } catch (error) {
      if (!isCurrent()) return;
      if (accessDenied(error)) {
        await (settings.current.onDenied ?? denyAccess)();
      } else {
        setRefreshError(settings.current.failureMessage);
      }
    } finally {
      if (isCurrent()) {
        running.current = false;
        setRefreshing(false);
        if (followNext.current) void follow(followNext.current);
      }
    }
  }

  /**
   * Reads again after a change made elsewhere, without marking the page busy, and answers whether what is shown changed.
   * While `hold` says the member is in the middle of something, the page keeps what it shows and `updateWaiting` says there
   * is more to see; `refresh` shows it. A failed read changes nothing: the page still works, and the next change reads again.
   */
  async function follow(hold: (fresh: T, shown: T) => boolean): Promise<boolean> {
    if (!mounted.current) return false;
    if (running.current) {
      // The read under way may have started before the change.
      followNext.current = hold;
      return false;
    }
    followNext.current = undefined;
    const base = seed.current;
    followRequest.current?.abort();
    const controller = new AbortController();
    followRequest.current = controller;
    const isCurrent = () => mounted.current && !controller.signal.aborted;
    try {
      const fresh = await latestRead.current(controller.signal);
      if (!isCurrent()) return false;
      const changed = JSON.stringify(fresh) !== JSON.stringify(current.current);
      const held = changed && hold(fresh, current.current);
      setUpdateWaiting(held);
      if (held) return false;
      setRefreshError("");
      if (!changed) return false;
      settings.current.beforeApply?.({ changed, manual: false });
      setSnapshot({ base, data: fresh });
      return true;
    } catch (error) {
      if (isCurrent() && accessDenied(error)) await (settings.current.onDenied ?? denyAccess)();
      return false;
    }
  }

  /** Shows what a save answered with. A read that started before the save is dropped; the save's own wakeup reads again. */
  function replace(update: (shown: T) => T) {
    followRequest.current?.abort();
    request.current?.abort();
    current.current = update(current.current);
    setSnapshot({ base: seed.current, data: current.current });
    if (!running.current) return;
    running.current = false;
    setRefreshing(false);
    if (followNext.current) void follow(followNext.current);
  }

  const runRef = useRef(run);
  useEffect(() => { runRef.current = run; });
  useEffect(() => {
    const onFocus = () => { if (settings.current.refreshOnFocus !== false) void runRef.current(false); };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);
  return { data, unavailable, refreshing, refreshError, updateWaiting, refresh: () => run(true), follow, replace, denyAccess };
}

export type LoadState<T> =
  | { status: "idle" | "loading" }
  | { status: "ready"; data: T }
  | { status: "error"; error: unknown };

interface LoadOptions {
  /** What is loaded. A new key discards the previous result. */
  key: string;
  /** Reloads when it changes, keeping the current result on screen. */
  revision?: string | number | undefined;
  /** False skips loading, such as while a menu is closed. */
  enabled?: boolean | undefined;
  refreshOnFocus?: boolean | undefined;
  /** Runs for each failure that was not aborted or superseded. */
  onError?: ((error: unknown) => void | Promise<void>) | undefined;
}

interface LoadResult<T> {
  key: string;
  revision: string | number | undefined;
  attempt: number;
  state: { status: "ready"; data: T } | { status: "error"; error: unknown };
  data: T | undefined;
}

// One read keyed by what is loaded. A new key starts over; a new revision or reload keeps the current result on
// screen. Each request aborts on unmount and when another supersedes it, and an aborted result is never applied.
export function useLoad<T>(load: (signal: AbortSignal) => Promise<T>, options: LoadOptions) {
  const { key, revision, enabled = true, refreshOnFocus = false } = options;
  const [result, setResult] = useState<LoadResult<T>>();
  const [resultKey, setResultKey] = useState(key);
  const [attempt, setAttempt] = useState(0);
  const [quiet, setQuiet] = useState(false);
  const quietRef = useRef(quiet);
  quietRef.current = quiet;
  const loadRef = useRef(load);
  loadRef.current = load;
  const onErrorRef = useRef(options.onError);
  onErrorRef.current = options.onError;
  if (resultKey !== key) {
    setResultKey(key);
    setResult(undefined);
  }

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const data = await loadRef.current(controller.signal);
        if (!controller.signal.aborted) setResult({ key, revision, attempt, state: { status: "ready", data }, data });
      } catch (error) {
        if (controller.signal.aborted) return;
        if (quietRef.current && !accessDenied(error)) {
          setResult((previous) => previous?.key === key ? { ...previous, revision, attempt } : { key, revision, attempt, state: { status: "error", error }, data: undefined });
          return;
        }
        setResult((previous) => ({ key, revision, attempt, state: { status: "error", error }, data: previous?.key === key ? previous.data : undefined }));
        try {
          await onErrorRef.current?.(error);
        } catch {
          // A failing error handler must not become an unhandled rejection.
        }
      }
    })();
    return () => controller.abort();
  }, [key, revision, enabled, attempt]);

  useEffect(() => {
    if (!enabled || !refreshOnFocus) return;
    const onFocus = () => {
      setQuiet(false);
      setAttempt((value) => value + 1);
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [enabled, refreshOnFocus]);

  const reload = useCallback(() => {
    setQuiet(false);
    setAttempt((value) => value + 1);
  }, []);
  /** Reads again after a change made elsewhere: never `reloading`, and a failed read keeps what is shown unless access was lost. */
  const follow = useCallback(() => {
    setQuiet(true);
    setAttempt((value) => value + 1);
  }, []);
  const current = result?.key === key ? result : undefined;
  const state: LoadState<T> = current?.state ?? { status: enabled ? "loading" : "idle" };
  return {
    state,
    data: current?.data,
    reloading: enabled && current !== undefined && (current.revision !== revision || (current.attempt !== attempt && !quiet)),
    reload,
    follow,
  };
}
