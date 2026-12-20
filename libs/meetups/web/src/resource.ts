import { useRouter } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { z } from "zod";
import { createOperationHeader } from "@folkstead/contracts/create-operation";
import { meetupWriteResultSchema } from "@folkstead/contracts/meetup";
import type { meetupPageSchema } from "@folkstead/contracts/meetup";
import { accessDenied, api, ApiError, communityPath, useAction, useCreateOperation, useRefreshedResource } from "#platform/web";

export type MeetupView = "upcoming" | "past";

export function meetupPath(communityId: string, meetupId?: string) {
  return communityPath(communityId) + "/meetups" + (meetupId ? "/" + encodeURIComponent(meetupId) : "");
}

export function meetupListPath(communityId: string, view: MeetupView, cursor?: string) {
  return meetupPath(communityId) + "?" + new URLSearchParams({ view, ...(cursor ? { cursor } : {}) }).toString();
}

export function meetupSeriesPath(communityId: string, seriesId: string) {
  return meetupPath(communityId) + "/series/" + encodeURIComponent(seriesId);
}

export type MeetupPage = z.infer<typeof meetupPageSchema>;

export function ballotPath(communityId: string, ballotId?: string) {
  return communityPath(communityId) + "/meetup-ballots" + (ballotId ? "/" + encodeURIComponent(ballotId) : "");
}

// Meetup writes answer with the Meetup's id; ballot writes also name the Meetup a conversion created.
const writeResultSchema = meetupWriteResultSchema.extend({ meetupId: z.uuid().nullable().optional() });

const conflictCodes = {
  stale: ["MEETUP_STALE", "MEETUP_BALLOT_STALE"],
  unavailable: ["MEETUP_ACTION_UNAVAILABLE", "MEETUP_BALLOT_ACTION_UNAVAILABLE"],
  operation: ["MEETUP_OPERATION_CONFLICT", "MEETUP_BALLOT_OPERATION_CONFLICT"],
};

function includesCode(codes: string[], error: ApiError) {
  return error.code !== undefined && codes.includes(error.code);
}

export function useMeetupResource<T>(initial: T, path: string, schema: z.ZodType<T>) {
  return useRefreshedResource(initial, path, schema, { failureMessage: "We couldn’t refresh the meetup information. Try refreshing again." });
}

export function useMeetupWrite(onDenied?: () => Promise<void>, onStale?: () => void | Promise<void>) {
  const router = useRouter();
  const operation = useCreateOperation();
  const action = useAction();
  const [conflict, setConflict] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  type Mutation = {
    path: string;
    method: "POST" | "PATCH" | "PUT";
    body: object;
    external: { key: string; settled: (detached: boolean) => void } | undefined;
    onSaved: (id: string, meetupId: string | null) => void | Promise<void>;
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
      let meetupId: string | null;
      try {
        const init = operation.request(body, method, path);
        if (mutation.external) {
          const headers = new Headers(init.headers);
          headers.set(createOperationHeader, mutation.external.key);
          init.headers = headers;
        }
        const result = await api(path, writeResultSchema, init);
        id = result.id;
        meetupId = result.meetupId ?? null;
      } catch (error) {
        // A dashboard visit can outlive this control when the member switches views.
        if (error instanceof ApiError && error.status < 500) mutation.external?.settled(!stillHere());
        if (stillHere()) {
          if (accessDenied(error)) {
            if (onDenied) await onDenied();
            else await router.invalidate();
            return;
          }
          if (error instanceof ApiError && (error.code === "MEETUP_IDEA_STALE" || error.code === "MEETUP_IDEA_UNAVAILABLE")) {
            operation.complete();
            action.setStatus({
              message: error.code === "MEETUP_IDEA_STALE"
                ? "This idea changed. Review your draft and propose again."
                : "This idea is closed. Return to Activity Ideas to see its status.",
              fields: {},
            });
            await router.invalidate({ sync: true });
            return;
          }
          const subject = error instanceof ApiError && error.code?.startsWith("MEETUP_BALLOT_") ? "ballot" : "meetup";
          if (error instanceof ApiError && error.code === "MEETUP_SERIES_PREVIEW_STALE") {
            operation.complete();
            await onStale?.();
            action.setStatus({ message: "The schedule changed. Review the dates again.", fields: {} });
            return;
          }
          if (error instanceof ApiError && includesCode(conflictCodes.stale, error)) {
            setConflict(true);
            action.setStatus({ message: onStale
              ? `This ${subject} has changed. Review the latest details before trying again.`
              : `This ${subject} has changed. Refresh and review the latest details before trying again.`, fields: {} });
            await onStale?.();
            return;
          }
          if (error instanceof ApiError && includesCode(conflictCodes.unavailable, error)) {
            await onUnavailable?.();
            if (stillHere()) action.setStatus({ message: `That action is no longer available for this ${subject}.`, fields: {} });
            return;
          }
          if (error instanceof ApiError && includesCode(conflictCodes.operation, error)) {
            operation.complete();
            action.setStatus({ message: `This request doesn’t match the earlier save. Check the ${subject} before trying again.`, fields: {} });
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
      mutation.external?.settled(!stillHere());
      if (stillHere()) await onSaved(id, meetupId);
    });
  }
  return { ...action, conflict, uncertain, acknowledge() {
    unresolved.current = undefined;
    setConflict(false);
    setUncertain(false);
    action.setStatus({ message: "", fields: {} });
  }, write(path: string, method: Mutation["method"], body: object, onSaved: Mutation["onSaved"], onUnavailable?: Mutation["onUnavailable"], external?: Mutation["external"]) {
    return send({ path, method, body, onSaved, onUnavailable, external });
  }, retry() {
    if (unresolved.current) return send(unresolved.current);
  } };
}
