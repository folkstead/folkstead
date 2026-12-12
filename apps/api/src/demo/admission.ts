import type { CallHandler, ExecutionContext, NestInterceptor } from "@nestjs/common";
import type express from "express";
import { finalize } from "rxjs";

interface PendingRequest { active: number; ended: boolean; complete(): void }

// Long-lived SSE streams must bypass the demo queue or they block every later request. List every stream route here.
function isEventStream(request: express.Request) {
  if (request.method !== "GET") return false;
  if (/^\/communities\/[^/]+\/(?:direct-messages\/events|chat-arrivals)\/?$/.test(request.path)) return true;
  const match = /^\/communities\/([^/]+)\/chat\/([^/]+)\/events\/?$/.exec(request.path);
  if (!match) return false;
  try {
    const feed = decodeURIComponent(match[2] ?? "");
    return feed === "community" || feed === "announcements";
  } catch {
    return false;
  }
}

// A disconnected browser does not cancel an already-running database or mail action.
export function demoAdmission(flushMail: () => Promise<void>) {
  const requests = new WeakMap<express.Request, PendingRequest>();
  let tail = Promise.resolve();
  function begin(request: express.Request) {
    const state = requests.get(request);
    if (state) state.active++;
    return () => {
      if (!state) return;
      state.active--;
      if (state.ended && state.active === 0) state.complete();
    };
  }
  const middleware: express.RequestHandler = (request, response, next) => {
    if (isEventStream(request)) {
      next();
      return;
    }
    const previous = tail;
    let finish: () => void = () => undefined;
    const completion = new Promise<void>((resolve) => { finish = resolve; });
    tail = previous.then(() => completion).then(flushMail);
    const state: PendingRequest = { active: 0, ended: false, complete: finish };
    requests.set(request, state);
    function ended() {
      state.ended = true;
      if (state.active === 0) state.complete();
    }
    response.once("finish", ended);
    response.once("close", ended);
    void previous.then(() => {
      if (response.destroyed) ended();
      else next();
    });
  };
  const interceptor: NestInterceptor = {
    intercept(context: ExecutionContext, next: CallHandler) {
      const end = begin(context.switchToHttp().getRequest<express.Request>());
      return next.handle().pipe(finalize(end));
    },
  };
  return { middleware, interceptor, begin };
}
