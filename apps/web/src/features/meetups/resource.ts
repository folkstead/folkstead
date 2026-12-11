import { useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import type { z } from "zod";
import { meetupWriteResultSchema } from "../../../../../libs/contracts/src/meetup";
import type { meetupPageSchema } from "../../../../../libs/contracts/src/meetup";
import { api, ApiError, communityPath } from "../../api";
import { useAction, useCreateOperation } from "../../state";

export type MeetupView = "upcoming" | "past";

export function meetupPath(communityId: string, meetupId?: string) {
  return communityPath(communityId) + "/meetups" + (meetupId ? "/" + encodeURIComponent(meetupId) : "");
}

export function meetupListPath(communityId: string, view: MeetupView, cursor?: string) {
  return meetupPath(communityId) + "?" + new URLSearchParams({ view, ...(cursor ? { cursor } : {}) }).toString();
}

export type MeetupPage = z.infer<typeof meetupPageSchema>;

export function meetupAccessDenied(error: unknown) {
  return error instanceof ApiError && (error.status === 401 || error.status === 403 || error.status === 404);
}

export function useMeetupResource<T>(initial: T, path: string, schema: z.ZodType<T>) {
  const router = useRouter();
  const [snapshot, setSnapshot] = useState<{ base: T; data: T }>();
  const [unavailable, setUnavailable] = useState(false);
  const seed = useRef(initial);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState("");
  const mounted = useRef(false);
  const request = useRef<AbortController>();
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

  async function refresh() {
    if (!mounted.current) return;
    const base = seed.current;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const isCurrent = () => mounted.current && !controller.signal.aborted;
    setRefreshing(true);
    setRefreshError("");
    try {
      const data = await api(path, schema, { signal: controller.signal });
      if (isCurrent()) setSnapshot({ base, data });
    } catch (error) {
      if (!isCurrent()) return;
      if (meetupAccessDenied(error)) {
        await denyAccess();
      } else {
        setRefreshError("We couldn’t refresh the meetup information. Try refreshing again.");
      }
    } finally {
      if (isCurrent()) setRefreshing(false);
    }
  }

  const refreshRef = useRef(refresh);
  useEffect(() => { refreshRef.current = refresh; });
  useEffect(() => {
    const onFocus = () => { void refreshRef.current(); };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);
  return {
    data: snapshot?.base === initial ? snapshot.data : initial,
    unavailable,
    refreshing,
    refreshError,
    refresh,
    denyAccess,
  };
}

export function useMeetupWrite(onDenied?: () => Promise<void>, onStale?: () => Promise<void>) {
  const router = useRouter();
  const operation = useCreateOperation();
  const action = useAction();
  const [conflict, setConflict] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  type Mutation = {
    path: string;
    method: "POST" | "PATCH" | "PUT";
    body: object;
    onSaved: (id: string) => void | Promise<void>;
    onUnavailable: (() => Promise<void>) | undefined;
  };
  const unresolved = useRef<Mutation>();

  function send(mutation: Mutation) {
    return action.run(async (isCurrent) => {
      const { path, method, body, onSaved, onUnavailable } = mutation;
      const source = router.latestLocation.pathname;
      const stillHere = () => isCurrent() && router.latestLocation.pathname === source;
      setConflict(false);
      setUncertain(false);
      unresolved.current = undefined;
      let id: string;
      try {
        ({ id } = await api(path, meetupWriteResultSchema, operation.request(body, method, path)));
      } catch (error) {
        if (stillHere()) {
          if (meetupAccessDenied(error)) {
            if (onDenied) await onDenied();
            else await router.invalidate();
            return;
          }
          if (error instanceof ApiError && error.code === "MEETUP_STALE") {
            setConflict(true);
            action.setStatus({ message: onStale
              ? "This meetup has changed. Review the latest details before trying again."
              : "This meetup has changed. Refresh and review the latest details before trying again.", fields: {} });
            await onStale?.();
            return;
          }
          if (error instanceof ApiError && error.code === "MEETUP_ACTION_UNAVAILABLE") {
            await onUnavailable?.();
            if (stillHere()) action.setStatus({ message: "That action is no longer available for this meetup.", fields: {} });
            return;
          }
          if (error instanceof ApiError && error.code === "MEETUP_OPERATION_CONFLICT") {
            operation.complete();
            action.setStatus({ message: "This request doesn’t match the earlier save. Check the meetup before trying again.", fields: {} });
            return;
          }
          if (!(error instanceof ApiError) || error.status >= 500) {
            unresolved.current = mutation;
            setUncertain(true);
          }
        }
        throw error;
      }
      operation.complete();
      if (stillHere()) await onSaved(id);
    });
  }
  return { ...action, conflict, uncertain, acknowledge() {
    unresolved.current = undefined;
    setConflict(false);
    setUncertain(false);
    action.setStatus({ message: "", fields: {} });
  }, write(path: string, method: Mutation["method"], body: object, onSaved: Mutation["onSaved"], onUnavailable?: Mutation["onUnavailable"]) {
    return send({ path, method, body, onSaved, onUnavailable });
  }, retry() {
    if (unresolved.current) return send(unresolved.current);
  } };
}
