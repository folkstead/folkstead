import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { z } from "zod";
import { communityLiveEventSchema } from "#contracts/community-live";
import type { CommunityLiveEvent } from "#contracts/community-live";
import { meetupDetailSchema, meetupSeriesEditPreviewSchema, meetupWriteResultSchema } from "#contracts/meetup";
import { meetupBallotDetailSchema, meetupBallotWriteResultSchema } from "#meetups/contracts";
import { meetup } from "../db/schema.js";
import { blockBetween, setSwitches } from "../testing/community-world.js";
import { openDirectFixture } from "../testing/direct-messages.js";
import type { DirectFixture, DirectName } from "../testing/direct-messages.js";
import { openTestApp } from "../testing/test-app.js";

let f: DirectFixture;

beforeAll(async () => { f = await openDirectFixture("community-events"); });
afterAll(async () => f?.close());
afterEach(() => { vi.useRealTimers(); });

const connected: CommunityLiveEvent = { topic: null };
const meetupsChanged: CommunityLiveEvent = { topic: "meetups" };
/** Long enough for a wakeup that should not come to have come. */
const quiet = 300;

const eventsPath = (communityId = f.communityId) => `/api/communities/${communityId}/events`;

/** Reads whole events, keeping one read in flight across timeouts so nothing is lost. */
function reading(response: Response) {
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toContain("text/event-stream");
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Expected an SSE body");
  const decoder = new TextDecoder();
  let buffer = "";
  let received = "";
  let pending: Promise<ReadableStreamReadResult<Uint8Array>> | undefined;
  return {
    get received() { return received; },
    async next(timeout = 2_000): Promise<CommunityLiveEvent | "closed" | "timeout"> {
      for (;;) {
        const boundary = buffer.indexOf("\n\n");
        if (boundary >= 0) {
          const raw = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          const data = raw.split("\n").find((line) => line.startsWith("data: "));
          if (!raw.startsWith("event: wakeup") || !data) continue;
          return communityLiveEventSchema.parse(JSON.parse(data.slice("data: ".length)));
        }
        pending ??= reader.read();
        const result = await Promise.race([pending, new Promise<"timeout">((resolve) => setTimeout(() => resolve("timeout"), timeout))]);
        if (result === "timeout") return "timeout";
        pending = undefined;
        if (result.done) return "closed";
        const text = decoder.decode(result.value, { stream: true });
        received += text;
        buffer += text;
      }
    },
    cancel: () => reader.cancel().catch(() => undefined),
  };
}

type Stream = ReturnType<typeof reading>;

/** Opens streams for members of one community, and closes them when the test is done. */
async function listening<Name extends DirectName>(names: readonly Name[], test: (stream: (name: Name) => Stream) => Promise<void>, communityId = f.communityId) {
  const streams = new Map<Name, Stream>();
  try {
    for (const name of names) {
      const stream = reading(await f.app.request(eventsPath(communityId), { cookie: f.cookies[name] }));
      streams.set(name, stream);
      expect(await stream.next()).toEqual(connected);
    }
    await test((name) => {
      const stream = streams.get(name);
      if (!stream) throw new Error("No stream for " + name);
      return stream;
    });
  } finally {
    await Promise.all([...streams.values()].map((stream) => stream.cancel()));
  }
}

const meetups = (communityId = f.communityId) => `/api/communities/${communityId}/meetups`;
const ballots = () => `/api/communities/${f.communityId}/meetup-ballots`;
const plan = {
  title: "Garden walk", description: "", localStart: "2040-01-15T15:00", planningZone: "UTC",
  utcOffsetMinutes: 0, durationMinutes: 60, mode: "in-person", location: "Old gate",
};

function send(name: DirectName, method: string, path: string, json: object, key: string = randomUUID()) {
  return f.app.request(path, { cookie: f.cookies[name], method, headers: { "idempotency-key": key }, json });
}

async function read(name: DirectName, path: string) {
  const response = await f.app.request(path, { cookie: f.cookies[name] });
  expect(response.status).toBe(200);
  return meetupDetailSchema.parse(await response.json());
}

async function propose(overrides: object = {}) {
  const response = await send("alice", "POST", meetups(), { ...plan, ...overrides });
  expect(response.status).toBe(201);
  return meetups() + "/" + meetupWriteResultSchema.parse(await response.json()).id;
}

const rsvp = (answer: "yes" | "maybe" | "no" | null, expectedRsvpVersion = 0) => ({
  answer, participationMode: null, declineReason: null, proposalRevision: 1, expectedRsvpVersion,
});

/** A confirmed Meetup of Alice's that the named members are attending. */
async function confirmed(attending: readonly DirectName[]) {
  const path = await propose();
  for (const name of attending) expect((await send(name, "PUT", path + "/rsvp", rsvp("yes"))).status).toBe(200);
  expect((await send("alice", "POST", path + "/confirm", { expectedVersion: 1 })).status).toBe(200);
  return path;
}

async function photoBytes() {
  return new Uint8Array(await sharp({ create: { width: 16, height: 8, channels: 3, background: "#689944" } }).png().toBuffer());
}

it("opens for active members only and wakes the whole community after a commit with the topic and nothing else", async () => {
  expect((await f.app.request(eventsPath(), { cookie: f.cookies.bob, method: "HEAD" })).status).toBe(204);
  for (const method of ["GET", "HEAD"]) {
    expect((await f.app.request(eventsPath(), { method })).status).toBe(401);
    // Platform staff without a membership, and the owner of another community.
    expect((await f.app.request(eventsPath(), { cookie: f.cookies.staff, method })).status).toBe(404);
    expect((await f.app.request(eventsPath(), { cookie: f.cookies.other, method })).status).toBe(404);
    expect((await f.app.request(eventsPath(randomUUID()), { cookie: f.cookies.bob, method })).status).toBe(404);
  }
  await listening(["alice", "bob"], async (stream) => {
    const path = await propose({ title: "Secret supper" });
    for (const name of ["alice", "bob"] as const) {
      expect(await stream(name).next()).toEqual(meetupsChanged);
      expect(stream(name).received).not.toContain(path.split("/").at(-1));
      expect(stream(name).received).not.toContain("Secret supper");
      expect(stream(name).received).not.toContain(f.communityId);
    }
  });
});

it("keeps each community's changes to that community, for a member of both", async () => {
  const elsewhere = reading(await f.app.request(eventsPath(f.otherCommunityId), { cookie: f.cookies.bob }));
  try {
    expect(await elsewhere.next()).toEqual(connected);
    await listening(["bob"], async (stream) => {
      await propose();
      expect(await stream("bob").next()).toEqual(meetupsChanged);
      expect(await elsewhere.next(quiet)).toBe("timeout");
      expect((await send("other", "POST", meetups(f.otherCommunityId), plan)).status).toBe(201);
      expect(await elsewhere.next()).toEqual(meetupsChanged);
      expect(await stream("bob").next(quiet)).toBe("timeout");
    });
  } finally {
    await elsewhere.cancel();
  }
});

it("wakes members once for every kind of Meetup change, and not for a refused or repeated one", async () => {
  await listening(["dave"], async (stream) => {
    const dave = stream("dave");
    /** Sends a change, expects one wakeup, then sends the same change again and expects none. */
    async function change(name: DirectName, method: string, path: string, json: object) {
      const key = randomUUID();
      const response = await send(name, method, path, json, key);
      expect(response.ok, `${method} ${path}: ${response.status}`).toBe(true);
      expect(await dave.next(), `${method} ${path}`).toEqual(meetupsChanged);
      const repeated = await send(name, method, path, json, key);
      expect(repeated.ok, `repeated ${method} ${path}: ${repeated.status}`).toBe(true);
      expect(await dave.next(quiet), `repeated ${method} ${path}`).toBe("timeout");
      return response.json() as Promise<unknown>;
    }

    const path = meetups() + "/" + meetupWriteResultSchema.parse(await change("alice", "POST", meetups(), plan)).id;
    await change("bob", "PUT", path + "/rsvp", rsvp("yes"));
    await change("bob", "PUT", path + "/rsvp", rsvp(null, 1));
    await change("alice", "PATCH", path, { ...plan, title: "Garden stroll", expectedVersion: 1 });
    expect((await send("alice", "PATCH", path, { ...plan, title: "Too late", expectedVersion: 1 })).status).toBe(409);
    expect((await send("bob", "POST", path + "/confirm", { expectedVersion: 2 })).ok).toBe(false);
    expect(await dave.next(quiet)).toBe("timeout");
    await change("alice", "POST", path + "/confirm", { expectedVersion: 2 });
    await change("alice", "POST", path + "/cancel", { expectedVersion: 3 });

    const ballot = { title: "Game night", description: "", planningZone: "UTC", durationMinutes: 90, mode: "in-person", options: [
      { localStart: "2040-02-15T15:00", utcOffsetMinutes: 0 }, { localStart: "2040-02-16T15:00", utcOffsetMinutes: 0 },
    ] };
    const create = async () => ballots() + "/" + meetupBallotWriteResultSchema.parse(await change("alice", "POST", ballots(), ballot)).id;
    const converted = await create();
    const detail = meetupBallotDetailSchema.parse(await (await f.app.request(converted, { cookie: f.cookies.bob })).json());
    const optionId = detail.options[0]?.id;
    await change("bob", "PUT", converted + "/response", { optionIds: [optionId], expectedVersion: 0 });
    await change("alice", "POST", converted + "/convert", { optionId, location: "Community room", meetingUrl: "", expectedVersion: 1 });
    await change("alice", "POST", await create() + "/cancel", { expectedVersion: 1 });
  });
}, 30_000);

it("wakes members for a series edit and not for its preview", async () => {
  const preview = await send("alice", "POST", meetups() + "/series/preview", { ...plan, frequency: "weekly", endDate: "2040-02-12" });
  expect(preview.status).toBe(200);
  const { revision } = z.object({ revision: z.string() }).parse(await preview.json());
  await listening(["dave"], async (stream) => {
    const created = await send("alice", "POST", meetups() + "/series", { ...plan, frequency: "weekly", endDate: "2040-02-12", revision });
    expect(created.status).toBe(201);
    expect(await stream("dave").next()).toEqual(meetupsChanged);
    const path = meetups() + "/" + meetupWriteResultSchema.parse(await created.json()).id;
    const { version } = await read("alice", path);
    const draft = { scope: "future", edit: { ...plan, title: "Weekly walk", expectedVersion: version } };
    const review = meetupSeriesEditPreviewSchema.parse(await (await send("alice", "POST", path + "/edit-preview", draft)).json());
    expect(await stream("dave").next(quiet)).toBe("timeout");
    expect((await send("alice", "PATCH", path + "/series-edit", { ...draft, revision: review.revision })).status).toBe(200);
    expect(await stream("dave").next()).toEqual(meetupsChanged);
  });
});

it("wakes members for a photo added, uploads closed, and a photo removed", async () => {
  const path = await confirmed(["bob"]);
  f.app.db.update(meetup).set({ startAt: new Date() }).where(eq(meetup.id, path.split("/").at(-1) ?? "")).run();
  const body = await photoBytes();
  await listening(["dave"], async (stream) => {
    const key = randomUUID();
    const upload = () => f.app.request(path + "/photos", {
      cookie: f.cookies.bob, headers: { "idempotency-key": key, "content-type": "application/octet-stream", "x-photo-consent": "true" }, body,
    });
    const added = await upload();
    expect(added.status).toBe(201);
    expect(await stream("dave").next()).toEqual(meetupsChanged);
    expect((await upload()).status).toBe(201);
    expect(await stream("dave").next(quiet)).toBe("timeout");
    expect((await send("alice", "PATCH", path + "/photos/uploads", { open: false, expectedOpen: true })).status).toBe(200);
    expect(await stream("dave").next()).toEqual(meetupsChanged);
    const { id } = z.object({ id: z.uuid() }).parse(await added.json());
    expect((await send("bob", "DELETE", `${path}/photos/${id}`, {})).ok).toBe(true);
    expect(await stream("dave").next()).toEqual(meetupsChanged);
  });
});

it("tells only the author and the organizer about private feedback, and not the organizer when either blocked the other", async () => {
  const path = await confirmed(["bob", "carol"]);
  f.app.db.update(meetup).set({ startAt: new Date(Date.now() - 60_000) }).where(eq(meetup.id, path.split("/").at(-1) ?? "")).run();
  await listening(["owner", "alice", "bob", "carol", "dave"], async (stream) => {
    const key = randomUUID();
    const note = { body: "Lovely, thank you.", expectedVersion: 0 };
    expect((await send("bob", "PUT", path + "/feedback", note, key)).status).toBe(200);
    for (const name of ["alice", "bob"] as const) expect(await stream(name).next()).toEqual(meetupsChanged);
    expect((await send("bob", "PUT", path + "/feedback", note, key)).status).toBe(200);
    for (const name of ["owner", "alice", "bob", "carol", "dave"] as const) expect(await stream(name).next(quiet), name).toBe("timeout");

    expect((await send("carol", "PUT", path + "/feedback", note)).status).toBe(200);
    for (const name of ["alice", "carol"] as const) expect(await stream(name).next()).toEqual(meetupsChanged);
    blockBetween(f.app, f.communityId, f.member("carol").id, f.member("alice").id, f.member("carol").id);
    // Deleting is all a blocked author can still do, and Alice already cannot see the note.
    expect((await send("carol", "PUT", path + "/feedback", { body: null, expectedVersion: 1 })).status).toBe(200);
    expect(await stream("carol").next()).toEqual(meetupsChanged);
    for (const name of ["owner", "alice", "bob", "dave"] as const) expect(await stream(name).next(quiet), name).toBe("timeout");
  });
}, 30_000);

it("tells only the members it concerns about a greeting", async () => {
  // The organizer is not attending, and Dave has not replied, so neither may learn that anyone asked for a greeting.
  const path = await confirmed(["owner", "bob"]);
  const welcome = async (name: DirectName) => (await read(name, path)).welcome;
  const change = async (name: DirectName, input: object) => {
    expect((await send(name, "PUT", path + "/welcome", { proposalRevision: 1, ...input })).status).toBe(200);
  };
  await listening(["owner", "alice", "bob", "carol", "dave"], async (stream) => {
    async function heardBy(...heard: DirectName[]) {
      for (const name of ["owner", "alice", "bob", "carol", "dave"] as const) {
        if (heard.includes(name)) expect(await stream(name).next(), name).toEqual(meetupsChanged);
      }
      for (const name of ["owner", "alice", "bob", "carol", "dave"] as const) expect(await stream(name).next(quiet), name).toBe("timeout");
    }
    expect((await send("dave", "PUT", path + "/rsvp", rsvp("yes"))).status).toBe(200);
    await heardBy("owner", "alice", "bob", "carol", "dave");

    await change("bob", { action: "volunteer", shareName: true });
    await heardBy("bob", "owner", "dave");
    const offerId = (await welcome("owner"))?.volunteers[0]?.id;
    await change("owner", { action: "request", offerId, shareName: true });
    await heardBy("owner", "bob");
    const requestId = (await welcome("owner"))?.greeting?.id;
    await change("bob", { action: "decline", requestId });
    await heardBy("owner", "bob");
  });
}, 30_000);

it("refuses a stale tab whose page belongs to another account", async () => {
  const bob = f.member("bob").accountId;
  const stale = await f.app.request(eventsPath() + "?account=" + f.member("alice").accountId, { cookie: f.cookies.bob });
  expect(stale.status).toBe(409);
  expect(z.looseObject({ code: z.string() }).parse(await stale.json()).code).toBe("ACCOUNT_CHANGED");
  const header = await f.app.request(eventsPath(), { cookie: f.cookies.bob, headers: { "x-folkstead-account": f.member("alice").accountId } });
  expect(header.status).toBe(409);
  const current = reading(await f.app.request(eventsPath() + "?account=" + bob, { cookie: f.cookies.bob }));
  expect(await current.next()).toEqual(connected);
  await current.cancel();
});

it.each(["suspended", "revoked"] as const)("closes instead of delivering once the membership is %s, and again on an idle heartbeat", async (status) => {
  try {
    await listening(["carol"], async (stream) => {
      f.setStatus("carol", status);
      await propose();
      expect(await stream("carol").next()).toBe("closed");
      expect(stream("carol").received).not.toContain("meetups");
      expect((await f.app.request(eventsPath(), { cookie: f.cookies.carol })).status).toBe(404);
    });
    f.setStatus("carol", "active");
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    await listening(["carol"], async (stream) => {
      f.setStatus("carol", status);
      const closed = stream("carol").next();
      await vi.advanceTimersByTimeAsync(15_000);
      expect(await closed).toBe("closed");
    });
  } finally {
    f.setStatus("carol", "active");
  }
});

it("closes on sign-out before the next wakeup", async () => {
  const cookie = await f.app.signIn(f.email("dave"));
  const dave = reading(await f.app.request(eventsPath(), { cookie }));
  expect(await dave.next()).toEqual(connected);
  expect((await f.app.request("/api/auth/sign-out", { cookie, method: "POST", json: {} })).status).toBe(200);
  await propose();
  expect(await dave.next()).toBe("closed");
  expect(dave.received).not.toContain("meetups");
});

it("stays available with Chat and Meetups off", async () => {
  setSwitches(f.app, f.communityId, { chat: "off", meetups: "off" });
  try {
    expect((await f.app.request(meetups(), { cookie: f.cookies.bob })).ok).toBe(false);
    expect((await f.app.request(eventsPath(), { cookie: f.cookies.bob, method: "HEAD" })).status).toBe(204);
    await listening(["bob"], async (stream) => { expect(await stream("bob").next(quiet)).toBe("timeout"); });
  } finally {
    setSwitches(f.app, f.communityId, {});
  }
});

it("holds up neither ordinary requests nor a demo reset, and ends when the API stops", async () => {
  const demo = await openTestApp({ demo: true });
  let closing: Promise<void> | undefined;
  try {
    await demo.register("live-owner@example.test");
    const cookie = await demo.signIn("live-owner@example.test");
    const created = await demo.request("/api/communities", {
      cookie, headers: { "idempotency-key": randomUUID() },
      json: { name: "Live demo", purpose: "Stream", guidelines: "Kind", theme: "ink", displayName: "Streamer" },
    });
    const { id } = z.looseObject({ id: z.uuid() }).parse(await created.json());
    const stream = reading(await demo.request(`/api/communities/${id}/events`, { cookie }));
    expect(await stream.next()).toEqual(connected);
    // The limit only turns a real deadlock into a clear failure; a reset can take over a second on a slow runner.
    const signal = () => AbortSignal.timeout(15_000);
    expect((await demo.request("/api/health", { signal: signal() })).status).toBe(200);
    expect((await demo.request("/api/dev/demo/reset", { method: "POST", json: {}, signal: signal() })).status).toBe(200);
    // The reset did not wait for the stream to end.
    expect(await stream.next(quiet)).toBe("timeout");
    closing = demo.close();
    expect(await stream.next(10_000)).toBe("closed");
  } finally {
    await (closing ?? demo.close());
  }
}, 60_000);
