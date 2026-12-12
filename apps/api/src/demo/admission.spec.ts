import express from "express";
import { expect, it } from "vitest";
import { demoAdmission } from "./admission.js";

function deferred() {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}

it("keeps aborted active and queued requests behind the running operation", async () => {
  const app = express();
  const active = deferred();
  const release = deferred();
  const waiting = deferred();
  const last = deferred();
  const calls: string[] = [];
  app.use((request, _response, next) => {
    if (request.path === "/waiting") waiting.resolve();
    if (request.path === "/last") last.resolve();
    next();
  });
  const admission = demoAdmission(() => Promise.resolve());
  app.use(admission.middleware);
  app.get("/active", async (request, response) => {
    const end = admission.begin(request);
    try {
      active.resolve();
      await release.promise;
      calls.push("active");
      response.json({ ok: true });
    } finally { end(); }
  });
  app.get("/waiting", (_request, response) => { calls.push("waiting"); response.json({ ok: true }); });
  app.get("/last", (_request, response) => { calls.push("last"); response.json({ ok: true }); });
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((done) => server.once("listening", done));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing admission listener");
  const origin = "http://127.0.0.1:" + address.port;
  const firstAbort = new AbortController();
  const secondAbort = new AbortController();
  const first = fetch(origin + "/active", { signal: firstAbort.signal }).catch(() => null);
  try {
    await active.promise;
    const second = fetch(origin + "/waiting", { signal: secondAbort.signal }).catch(() => null);
    await waiting.promise;
    secondAbort.abort();
    await second;
    firstAbort.abort();
    await first;
    const third = fetch(origin + "/last");
    await last.promise;
    expect(calls).toEqual([]);
    release.resolve();
    expect((await third).status).toBe(200);
    expect(calls).toEqual(["active", "last"]);
  } finally {
    release.resolve();
    firstAbort.abort();
    secondAbort.abort();
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
  }
});

it.each([
  "/communities/c1/direct-messages/events",
  "/communities/c1/chat/community/events",
  "/communities/c1/chat/announcements/events",
  "/communities/c1/chat-arrivals",
])("does not queue ordinary requests behind an open event stream at %s", async (streamPath) => {
  const app = express();
  const admission = demoAdmission(() => Promise.resolve());
  app.use(admission.middleware);
  app.get(streamPath, (_request, response) => {
    response.setHeader("Content-Type", "text/event-stream");
    response.flushHeaders();
  });
  app.get("/communities/:communityId/direct-messages/summary", (_request, response) => { response.json({ ok: true }); });
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((done) => server.once("listening", done));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing admission listener");
  const origin = "http://127.0.0.1:" + address.port;
  const streamAbort = new AbortController();
  try {
    const stream = await fetch(origin + streamPath, { signal: streamAbort.signal });
    expect(stream.status).toBe(200);
    const summary = await fetch(origin + "/communities/c1/direct-messages/summary", { signal: AbortSignal.timeout(2000) });
    expect(summary.status).toBe(200);
  } finally {
    streamAbort.abort();
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
  }
});
