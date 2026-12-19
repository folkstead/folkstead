import express from "express";
import { afterEach, expect, it } from "vitest";
import { demoAdmission } from "./admission.js";

function deferred() {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}

const servers: Array<ReturnType<express.Express["listen"]>> = [];
const aborts: AbortController[] = [];
afterEach(async () => {
  for (const abort of aborts.splice(0)) abort.abort();
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
  }
});

async function serve(app: express.Express) {
  const server = app.listen(0, "127.0.0.1");
  servers.push(server);
  await new Promise<void>((done) => server.once("listening", done));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing admission listener");
  return "http://127.0.0.1:" + address.port;
}

function abortable() {
  const abort = new AbortController();
  aborts.push(abort);
  return abort;
}

function setup(flushMail: () => Promise<void> = () => Promise.resolve()) {
  const app = express();
  const admission = demoAdmission(flushMail);
  app.use(admission.middleware);
  return { app, admission };
}

// A tracked handler that signals when it starts and finishes only when released.
function slow(admission: ReturnType<typeof demoAdmission>, started: () => void, release: Promise<void>, log: string[], name: string): express.RequestHandler {
  return async (request, response) => {
    const end = admission.begin(request);
    try {
      log.push(name + ":start");
      started();
      await release;
      log.push(name + ":end");
      response.json({ ok: true });
    } finally { end(); }
  };
}

it("runs ordinary requests concurrently", async () => {
  const { app, admission } = setup();
  const log: string[] = [];
  const release = deferred();
  const first = deferred();
  const second = deferred();
  app.get("/one", slow(admission, first.resolve, release.promise, log, "one"));
  app.get("/two", slow(admission, second.resolve, release.promise, log, "two"));
  const origin = await serve(app);
  const one = fetch(origin + "/one");
  const two = fetch(origin + "/two");
  await Promise.race([
    Promise.all([first.promise, second.promise]),
    new Promise((_, reject) => setTimeout(() => reject(new Error("Requests did not overlap")), 1500)),
  ]);
  expect(log).toEqual(["one:start", "two:start"]);
  release.resolve();
  expect((await one).status).toBe(200);
  expect((await two).status).toBe(200);
});

it("makes exclusive work wait for running requests, including aborted ones whose handler still runs", async () => {
  const { app, admission } = setup();
  const log: string[] = [];
  const release = deferred();
  const started = deferred();
  const reset = deferred();
  app.get("/active", slow(admission, started.resolve, release.promise, log, "active"));
  app.post("/reset", async (request, response) => {
    const end = admission.begin(request);
    try {
      reset.resolve();
      await admission.exclusive(request, async () => { log.push("reset"); await Promise.resolve(); });
      response.json({ ok: true });
    } finally { end(); }
  });
  const origin = await serve(app);
  const abort = abortable();
  const active = fetch(origin + "/active", { signal: abort.signal }).catch(() => null);
  await started.promise;
  abort.abort();
  await active;
  const resetResponse = fetch(origin + "/reset", { method: "POST" });
  await reset.promise;
  await new Promise((done) => setTimeout(done, 100));
  expect(log).toEqual(["active:start"]);
  release.resolve();
  expect((await resetResponse).status).toBe(200);
  expect(log).toEqual(["active:start", "active:end", "reset"]);
});

it("runs a request that arrives during exclusive work only after the exclusive work finishes", async () => {
  const { app, admission } = setup();
  const log: string[] = [];
  const release = deferred();
  const inside = deferred();
  app.post("/reset", async (request, response) => {
    const end = admission.begin(request);
    try {
      await admission.exclusive(request, async () => { log.push("reset:start"); inside.resolve(); await release.promise; log.push("reset:end"); });
      response.json({ ok: true });
    } finally { end(); }
  });
  app.get("/late", (_request, response) => { log.push("late"); response.json({ ok: true }); });
  const origin = await serve(app);
  const reset = fetch(origin + "/reset", { method: "POST" });
  await inside.promise;
  const late = fetch(origin + "/late");
  await new Promise((done) => setTimeout(done, 100));
  expect(log).toEqual(["reset:start"]);
  release.resolve();
  expect((await late).status).toBe(200);
  expect((await reset).status).toBe(200);
  expect(log).toEqual(["reset:start", "reset:end", "late"]);
});

it("does not let a new request overtake a waiting exclusive operation", async () => {
  const { app, admission } = setup();
  const log: string[] = [];
  const release = deferred();
  const started = deferred();
  const waiting = deferred();
  app.get("/active", slow(admission, started.resolve, release.promise, log, "active"));
  app.post("/reset", async (request, response) => {
    const end = admission.begin(request);
    try {
      waiting.resolve();
      await admission.exclusive(request, () => { log.push("reset"); return Promise.resolve(); });
      response.json({ ok: true });
    } finally { end(); }
  });
  app.get("/late", (_request, response) => { log.push("late"); response.json({ ok: true }); });
  const origin = await serve(app);
  const active = fetch(origin + "/active");
  await started.promise;
  const reset = fetch(origin + "/reset", { method: "POST" });
  await waiting.promise;
  await new Promise((done) => setTimeout(done, 50));
  const late = fetch(origin + "/late");
  await new Promise((done) => setTimeout(done, 100));
  expect(log).toEqual(["active:start"]);
  release.resolve();
  await Promise.all([active, reset, late]);
  expect(log).toEqual(["active:start", "active:end", "reset", "late"]);
});

it("does not let an aborted request still waiting in the queue release a share it never held", async () => {
  const log: string[] = [];
  const queued = deferred();
  const app = express();
  app.use((request, _response, next) => { if (request.path === "/queued") queued.resolve(); next(); });
  const admission = demoAdmission(() => Promise.resolve());
  app.use(admission.middleware);
  const release = deferred();
  const started = deferred();
  app.get("/active", slow(admission, started.resolve, release.promise, log, "active"));
  app.post("/reset", async (request, response) => {
    const end = admission.begin(request);
    try {
      await admission.exclusive(request, () => { log.push("reset"); return Promise.resolve(); });
      response.json({ ok: true });
    } finally { end(); }
  });
  app.get("/queued", (_request, response) => { log.push("queued"); response.json({ ok: true }); });
  const origin = await serve(app);
  const active = fetch(origin + "/active");
  await started.promise;
  const reset = fetch(origin + "/reset", { method: "POST" });
  await new Promise((done) => setTimeout(done, 50));
  const abort = abortable();
  const waiting = fetch(origin + "/queued", { signal: abort.signal }).catch(() => null);
  await queued.promise;
  await new Promise((done) => setTimeout(done, 50));
  abort.abort();
  await waiting;
  await new Promise((done) => setTimeout(done, 100));
  expect(log).toEqual(["active:start"]);
  release.resolve();
  await Promise.all([active, reset]);
  expect(log).toEqual(["active:start", "active:end", "reset"]);
  expect((await fetch(origin + "/active", { signal: AbortSignal.timeout(2000) }).catch(() => null))?.status).toBe(200);
});

it.each([
  "/anything/stream",
  "/communities/c1/chat/community/events",
  "/communities/c1/chat-arrivals",
  "/communities/c1/events",
])("does not hold ordinary requests or exclusive work behind an open event stream at %s", async (streamPath) => {
  const { app, admission } = setup();
  app.get(streamPath, (_request, response) => {
    response.setHeader("Content-Type", "text/event-stream");
    response.flushHeaders();
  });
  app.get("/ordinary", (_request, response) => { response.json({ ok: true }); });
  app.post("/reset", async (request, response) => {
    await admission.exclusive(request, () => Promise.resolve());
    response.json({ ok: true });
  });
  const origin = await serve(app);
  const stream = await fetch(origin + streamPath, { signal: abortable().signal });
  expect(stream.status).toBe(200);
  expect((await fetch(origin + "/ordinary", { signal: AbortSignal.timeout(2000) })).status).toBe(200);
  expect((await fetch(origin + "/reset", { method: "POST", signal: AbortSignal.timeout(2000) })).status).toBe(200);
  expect((await fetch(origin + "/ordinary", { signal: AbortSignal.timeout(2000) })).status).toBe(200);
});

it("captures earlier mail before exclusive work runs", async () => {
  const log: string[] = [];
  const { app, admission } = setup(() => { log.push("flush"); return Promise.resolve(); });
  app.post("/reset", async (request, response) => {
    await admission.exclusive(request, () => { log.push("reset"); return Promise.resolve(); });
    response.json({ ok: true });
  });
  app.get("/ordinary", (_request, response) => { response.json({ ok: true }); });
  const origin = await serve(app);
  await fetch(origin + "/ordinary");
  expect(log).toEqual([]);
  await fetch(origin + "/reset", { method: "POST" });
  expect(log).toEqual(["flush", "reset"]);
});
