import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { directEventSchema } from "../../../../libs/contracts/src/direct-message.js";
import type { DirectEvent } from "../../../../libs/contracts/src/direct-message.js";
import { directConversation } from "../db/schema.js";
import { openDirectFixture } from "../testing/direct-messages.js";
import type { DirectFixture, DirectName } from "../testing/direct-messages.js";

let f: DirectFixture;

beforeAll(async () => { f = await openDirectFixture("dm-events"); });
afterAll(async () => f?.close());
afterEach(() => { vi.useRealTimers(); });

// Reads whole SSE events from a stream, keeping one read in flight across timeouts so no chunk is lost.
async function subscribe(cookie: string, communityId = f.communityId) {
  const response = await f.app.request(f.base(communityId) + "/events", { cookie });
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
    async next(timeout = 2_000): Promise<DirectEvent | "closed" | "timeout"> {
      for (;;) {
        const boundary = buffer.indexOf("\n\n");
        if (boundary >= 0) {
          const raw = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          const data = raw.split("\n").find((line) => line.startsWith("data: "));
          if (!raw.startsWith("event: wakeup") || !data) continue;
          return directEventSchema.parse(JSON.parse(data.slice("data: ".length)));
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
    cancel: () => reader.cancel(),
  };
}

const head = (name: DirectName, communityId = f.communityId) => f.app.request(f.base(communityId) + "/events", { cookie: f.cookies[name], method: "HEAD" });

it("wakes both participants after a send without carrying content, and nobody else", async () => {
  expect((await head("bob")).status).toBe(204);
  expect((await head("staff")).status).toBe(404);
  const id = await f.between("alice", "bob");
  const bob = await subscribe(f.cookies.bob);
  const alice = await subscribe(f.cookies.alice);
  const carol = await subscribe(f.cookies.carol);
  const bobInBElsewhere = await subscribe(f.cookies.bob, f.otherCommunityId);
  try {
    const initial = await bob.next();
    expect(initial).toEqual({ head: 0, conversationId: null });
    expect(await alice.next()).toEqual({ head: 0, conversationId: null });
    expect(await carol.next()).toEqual({ head: 0, conversationId: null });
    expect(await bobInBElsewhere.next()).toEqual({ head: 0, conversationId: null });
    const secret = "Secret body " + randomUUID();
    await f.message(await f.send("alice", id, secret));
    expect(await bob.next()).toEqual({ head: 1, conversationId: id });
    expect(await alice.next()).toEqual({ head: 1, conversationId: id });
    expect(await carol.next(500)).toBe("timeout");
    expect(await bobInBElsewhere.next(500)).toBe("timeout");
    // A block is announced only as the same generic wakeup, without moving the head.
    expect((await f.app.request(f.base() + `/${id}/block`, { cookie: f.cookies.alice, method: "PUT" })).status).toBe(200);
    expect(await bob.next()).toEqual({ head: 1, conversationId: id });
    expect((await f.app.request(f.base() + `/${id}/block`, { cookie: f.cookies.alice, method: "DELETE" })).status).toBe(200);
    expect(await bob.next()).toEqual({ head: 1, conversationId: id });
    // Muting and reading reach only the member's own devices.
    await alice.next();
    await alice.next();
    expect((await f.app.request(f.base() + `/${id}/mute`, { cookie: f.cookies.bob, method: "PUT" })).status).toBe(200);
    expect(await bob.next()).toEqual({ head: 1, conversationId: id });
    expect(await alice.next(500)).toBe("timeout");
    for (const stream of [bob, alice, carol, bobInBElsewhere]) {
      expect(stream.received).not.toContain(secret);
      expect(stream.received).not.toContain("body");
    }
    expect(carol.received).not.toContain(id);
  } finally {
    await Promise.all([bob.cancel(), alice.cancel(), carol.cancel(), bobInBElsewhere.cancel()]);
  }
});

it("closes on sign-out before delivering the next wakeup", async () => {
  const cookie = await f.app.signIn(f.email("dave"));
  const id = await f.between("carol", "dave");
  const dave = await subscribe(cookie);
  await dave.next();
  expect((await f.app.request("/api/auth/sign-out", { cookie, method: "POST", json: {} })).status).toBe(200);
  await f.message(await f.send("carol", id, "After sign-out"));
  expect(await dave.next()).toBe("closed");
  expect(dave.received).not.toContain(id);
});

it("reports a moved durable head on the heartbeat and closes when the membership is suspended", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  const id = await f.between("owner", "carol");
  const carol = await subscribe(f.cookies.carol);
  try {
    const initial = await carol.next();
    if (initial === "closed" || initial === "timeout") throw new Error("Expected an initial wakeup");
    const row = f.app.db.select().from(directConversation).where(eq(directConversation.id, id)).get();
    if (!row) throw new Error("Missing conversation");
    // A commit whose in-process wakeup was lost still reaches the reader on the next heartbeat.
    f.app.db.update(directConversation).set({ changeHead: row.changeHead + 1 }).where(eq(directConversation.id, id)).run();
    const moved = carol.next();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await moved).toEqual({ head: initial.head + 1, conversationId: null });
    f.setStatus("carol", "suspended");
    const closed = carol.next();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await closed).toBe("closed");
    expect((await f.app.request(f.base() + "/events", { cookie: f.cookies.carol })).status).toBe(404);
  } finally {
    f.setStatus("carol", "active");
    await carol.cancel().catch(() => undefined);
  }
});

it("closes an open stream when a participant is suspended between deliveries", async () => {
  const id = await f.between("alice", "dave");
  const alice = await subscribe(f.cookies.alice);
  try {
    await alice.next();
    f.setStatus("alice", "suspended");
    // Dave cannot send to a suspended member, but his own read state still wakes nobody else; block instead.
    expect((await f.app.request(f.base() + `/${id}/block`, { cookie: f.cookies.dave, method: "PUT" })).status).toBe(200);
    expect(await alice.next()).toBe("closed");
    expect(alice.received).not.toContain(id);
  } finally {
    f.setStatus("alice", "active");
    await f.app.request(f.base() + `/${id}/block`, { cookie: f.cookies.dave, method: "DELETE" });
    await alice.cancel().catch(() => undefined);
  }
});
