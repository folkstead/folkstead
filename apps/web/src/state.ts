import { useRouter } from "@tanstack/react-router";
import { createContext, useEffect, useRef, useState } from "react";
import type { z } from "zod";
import { createOperationHeader } from "../../../libs/contracts/src/create-operation";
import { api, ApiError, jsonPost } from "./api";

interface ActionStatus {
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

export function useNotice() {
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (notice) {
      const timer = window.setTimeout(() => setNotice(""), 4_000);
      return () => window.clearTimeout(timer);
    }
  }, [notice]);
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
  // Runs just before a refreshed snapshot is applied.
  beforeApply?: (outcome: { changed: boolean; manual: boolean }) => void;
}

// Route data plus a refreshable snapshot, revalidated on request and whenever the window regains focus.
export function useRefreshedResource<T>(initial: T, path: string, schema: z.ZodType<T>, options: RefreshOptions) {
  const router = useRouter();
  const [snapshot, setSnapshot] = useState<{ base: T; data: T }>();
  const [unavailable, setUnavailable] = useState(false);
  const seed = useRef(initial);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState("");
  const mounted = useRef(false);
  const request = useRef<AbortController>();
  const data = snapshot?.base === initial ? snapshot.data : initial;
  const current = useRef(data);
  current.current = data;
  const settings = useRef(options);
  settings.current = options;
  useEffect(() => {
    seed.current = initial;
    mounted.current = true;
    setUnavailable(false);
    setRefreshing(false);
    setRefreshError("");
    return () => {
      mounted.current = false;
      request.current?.abort();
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
    const controller = new AbortController();
    request.current = controller;
    const isCurrent = () => mounted.current && !controller.signal.aborted;
    setRefreshing(true);
    setRefreshError("");
    try {
      const fresh = await api(path, schema, { signal: controller.signal });
      if (isCurrent()) {
        const changed = JSON.stringify(fresh) !== JSON.stringify(current.current);
        settings.current.beforeApply?.({ changed, manual });
        setSnapshot({ base, data: settings.current.keepEqual && !changed ? current.current : fresh });
      }
    } catch (error) {
      if (!isCurrent()) return;
      if (accessDenied(error)) {
        await (settings.current.onDenied ?? denyAccess)();
      } else {
        setRefreshError(settings.current.failureMessage);
      }
    } finally {
      if (isCurrent()) setRefreshing(false);
    }
  }

  const runRef = useRef(run);
  useEffect(() => { runRef.current = run; });
  useEffect(() => {
    const onFocus = () => { void runRef.current(false); };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);
  return { data, unavailable, refreshing, refreshError, refresh: () => run(true), denyAccess };
}
