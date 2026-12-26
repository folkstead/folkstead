import type { ZodType } from "zod";
import { api } from "#platform/web";

/**
 * How long one request may take, its body included, before it counts as hung. The longest answers here are 100 changes or
 * 50 conversations, usually under 100 KB, which takes about 16 seconds on a 50 kbps phone connection.
 */
const requestDeadline = 30_000;

/**
 * Reads that something waits for, so that it would wait forever if one hung. Each request has its own deadline and then
 * fails with a `TimeoutError`. Do not send a message or a photo through it: the server can have accepted it.
 */
export function timedRequests() {
  const waiting = new Set<{ since: number; stop: (late: boolean) => void }>();
  function stopOverdue(late: boolean) {
    for (const request of waiting) if (Date.now() - request.since >= requestDeadline) request.stop(late);
  }
  return {
    async ask<T>(path: string, schema: ZodType<T>, { signal, ...init }: RequestInit = {}) {
      const request = new AbortController();
      let passed = false;
      // The first stop decides how the request ended.
      const stop = (late: boolean) => {
        if (request.signal.aborted) return;
        passed = late;
        request.abort();
      };
      const cancel = () => stop(false);
      const entry = { since: Date.now(), stop };
      const timer = setTimeout(() => stop(true), requestDeadline);
      // Joined by hand, because the web view of an older Android device has no `AbortSignal.any`.
      signal?.addEventListener("abort", cancel);
      if (signal?.aborted) cancel();
      waiting.add(entry);
      try {
        return await api(path, schema, { ...init, signal: request.signal });
      } catch (error) {
        throw passed ? new DOMException("The request passed its deadline", "TimeoutError") : error;
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener("abort", cancel);
        waiting.delete(entry);
      }
    },
    /** Cancels every request, for a caller that asks again. Each fails with an `AbortError`. */
    cancel: () => { for (const request of waiting) request.stop(false); },
    /**
     * Timers can stand still while the page is in the background, so on return the clock decides. These end what is past
     * its deadline: as cancelled for a caller that asks again, or as timed out for one that tells the member.
     */
    cancelOverdue: () => stopOverdue(false),
    timeOutOverdue: () => stopOverdue(true),
  };
}

/** Whether a request was cancelled, rather than failed or timed out. */
export function wasCancelled(error: unknown) {
  return error instanceof DOMException && error.name === "AbortError";
}
