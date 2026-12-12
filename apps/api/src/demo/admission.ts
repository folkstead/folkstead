import type { CallHandler, ExecutionContext, NestInterceptor } from "@nestjs/common";
import type express from "express";
import { finalize } from "rxjs";

interface PendingRequest { active: number; ended: boolean; granted: boolean; released: boolean; response: express.Response }
interface Waiter { exclusive: boolean; grant(): void }

// Ordinary requests share the demo and run concurrently. Seed and reset take it alone: they wait for every
// running request, and requests that arrive meanwhile wait behind them, so a reset can never be starved.
// A disconnected browser does not cancel an already-running database or mail action, so a request keeps its
// share until its response has ended and every tracked action (see begin) has finished.
export function demoAdmission(flushMail: () => Promise<void>) {
  const requests = new WeakMap<express.Request, PendingRequest>();
  const queue: Waiter[] = [];
  let shared = 0;
  let exclusiveActive = false;
  function pump() {
    for (let next = queue[0]; next; next = queue[0]) {
      if (exclusiveActive || (next.exclusive && shared > 0)) return;
      queue.shift();
      if (next.exclusive) exclusiveActive = true;
      else shared++;
      next.grant();
    }
  }
  function acquire(exclusive: boolean) {
    return new Promise<void>((resolve) => {
      queue.push({ exclusive, grant: resolve });
      pump();
    });
  }
  function streaming(response: express.Response) {
    return String(response.getHeader("Content-Type") ?? "").startsWith("text/event-stream");
  }
  // Once its work is done, an open event stream no longer holds the demo: it closes itself when a reset deletes its session.
  function settle(state: PendingRequest) {
    // A request still waiting in the queue holds nothing to release; it is released after its turn if its client left.
    if (!state.granted || state.released || state.active > 0 || !(state.ended || streaming(state.response))) return;
    state.released = true;
    shared--;
    pump();
  }
  function begin(request: express.Request) {
    const state = requests.get(request);
    if (state) state.active++;
    return () => {
      if (!state) return;
      state.active--;
      settle(state);
    };
  }
  const middleware: express.RequestHandler = (request, response, next) => {
    const state: PendingRequest = { active: 0, ended: false, granted: false, released: false, response };
    requests.set(request, state);
    function ended() {
      state.ended = true;
      settle(state);
    }
    response.once("finish", ended);
    response.once("close", ended);
    void acquire(false).then(() => {
      state.granted = true;
      if (response.destroyed) {
        ended();
        return;
      }
      next();
      // A plain handler that opened a stream without tracked work has already set its headers by now.
      settle(state);
    });
  };
  const interceptor: NestInterceptor = {
    intercept(context: ExecutionContext, next: CallHandler) {
      const end = begin(context.switchToHttp().getRequest<express.Request>());
      return next.handle().pipe(finalize(end));
    },
  };
  // Runs a task with sole access once running requests have finished. The calling request gives up its own share first.
  async function exclusive<T>(request: express.Request, task: () => Promise<T>) {
    const state = requests.get(request);
    if (state && !state.released) {
      state.released = true;
      shared--;
    }
    await acquire(true);
    try {
      // Mail sent by earlier requests must reach the inbox before a reset clears it.
      await flushMail();
      return await task();
    } finally {
      exclusiveActive = false;
      pump();
    }
  }
  return { middleware, interceptor, begin, exclusive };
}

export type DemoAdmission = ReturnType<typeof demoAdmission>;
