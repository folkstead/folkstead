import { createContext, useEffect, useRef, useState } from "react";
import { createOperationHeader } from "../../../libs/contracts/src/create-operation";
import { ApiError, jsonPost } from "./api";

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
