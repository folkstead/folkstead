import type { Request, Response } from "express";
import type { PlatformAuth } from "../auth/auth.js";
import { readPlatformSession } from "../auth/session.guard.js";
import type { AppDatabase } from "../db/database.js";

const heartbeatMilliseconds = 15_000;

export interface WakeupStreamOptions {
  request: Request;
  response: Response;
  auth: PlatformAuth;
  db: AppDatabase;
  accountId: string;
  // Throws when the member may no longer receive this stream.
  authorize: () => void;
  // The durable change head. The heartbeat sends a wakeup when it moved, so a lost in-process wakeup still arrives.
  head: () => number;
  // Registers for in-process wakeups published after a commit. A wakeup may carry a detail for the event data.
  subscribe: (wake: (detail?: string) => void) => () => void;
  // The event data for the current head and a wakeup's detail (null when there is none).
  data: (head: number, detail: string | null) => object;
  // Open streams, so the module can close them on shutdown.
  streams: Set<() => void>;
}

// A same-origin SSE stream used only as an invalidation signal. It authenticates on connect, revalidates the
// original session and the member's access before every delivery and on a 15-second heartbeat, and closes on
// revocation or expiry.
export function streamWakeups({ request, response, auth, db, accountId, authorize, head, subscribe, data, streams }: WakeupStreamOptions) {
  response.status(200);
  response.set({
    "Cache-Control": "no-cache, no-store", "Content-Type": "text/event-stream",
    Connection: "keep-alive", "X-Accel-Buffering": "no",
  });
  response.flushHeaders();
  let lastHead = -1;
  let closed = false;
  const pending = new Set<string>();
  const send = () => {
    if (closed) return;
    const current = head();
    const details: Array<string | null> = [...pending];
    pending.clear();
    if (details.length === 0 && current !== lastHead) details.push(null);
    lastHead = current;
    for (const detail of details) response.write(`event: wakeup\ndata: ${JSON.stringify(data(current, detail))}\n\n`);
  };
  let close = () => undefined;
  let verifying = false;
  let verifyAgain = false;
  const verify = async (heartbeatComment = false) => {
    if (closed) return;
    if (verifying) {
      verifyAgain = true;
      return;
    }
    verifying = true;
    try {
      do {
        verifyAgain = false;
        const session = await readPlatformSession(auth, db, request.headers);
        if (closed) return;
        if (session.status !== "active" || session.account.id !== accountId) {
          close();
          return;
        }
        authorize();
        send();
        if (heartbeatComment && !response.writableEnded) response.write(": heartbeat\n\n");
        heartbeatComment = false;
      } while (verifyAgain && !closed);
    } catch {
      close();
    } finally {
      verifying = false;
      if (verifyAgain && !closed) void verify();
    }
  };
  const unsubscribe = subscribe((detail) => {
    if (detail !== undefined) pending.add(detail);
    void verify();
  });
  const heartbeat = setInterval(() => { void verify(true); }, heartbeatMilliseconds);
  close = () => {
    if (closed) return;
    closed = true;
    clearInterval(heartbeat);
    unsubscribe();
    streams.delete(close);
    if (!response.writableEnded) response.end();
  };
  streams.add(close);
  response.once("close", close);
  send();
}
