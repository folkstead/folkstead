import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { chatArrivalSchema, chatMessageSchema } from "../../../../libs/contracts/src/chat.js";
import type { ChatArrival } from "../../../../libs/contracts/src/chat.js";
import { openDirectFixture } from "../testing/direct-messages.js";
import type { DirectFixture, DirectName } from "../testing/direct-messages.js";
import { recordMemberJoined } from "#chat/api";
import { setSwitches } from "../testing/community-world.js";

let f: DirectFixture;

beforeAll(async () => { f = await openDirectFixture("chat-arrivals"); });
afterAll(async () => f?.close());

const path = (communityId = f.communityId) => `/api/communities/${communityId}/chat-arrivals`;

// Reads whole SSE events from a stream, keeping one read in flight across timeouts so no chunk is lost.
async function subscribe(name: DirectName, communityId = f.communityId) {
  const response = await f.app.request(path(communityId), { cookie: f.cookies[name] });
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
    async next(timeout = 2_000): Promise<ChatArrival | "closed" | "timeout"> {
      for (;;) {
        const boundary = buffer.indexOf("\n\n");
        if (boundary >= 0) {
          const raw = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          const data = raw.split("\n").find((line) => line.startsWith("data: "));
          if (!raw.startsWith("event: wakeup") || !data) continue;
          return chatArrivalSchema.parse(JSON.parse(data.slice("data: ".length)));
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

async function post(name: DirectName, feed: "community" | "announcements", body: string) {
  const response = await f.app.request(`/api/communities/${f.communityId}/chat/${feed}/messages`, {
    cookie: f.cookies[name], headers: { "idempotency-key": randomUUID() }, json: { body },
  });
  expect(response.status).toBe(201);
  return chatMessageSchema.parse(await response.json());
}

it("checks access with HEAD", async () => {
  expect((await f.app.request(path(), { cookie: f.cookies.bob, method: "HEAD" })).status).toBe(204);
  expect((await f.app.request(path(), { cookie: f.cookies.staff, method: "HEAD" })).status).toBe(404);
  expect((await f.app.request(path(f.otherCommunityId), { cookie: f.cookies.carol })).status).toBe(404);
});

it("sends other members the id of a new Community Chat message or Announcement, and not the author", async () => {
  const bob = await subscribe("bob");
  const alice = await subscribe("alice");
  const elsewhere = await subscribe("bob", f.otherCommunityId);
  try {
    expect(await bob.next()).toEqual({ messageId: null });
    expect(await alice.next()).toEqual({ messageId: null });
    expect(await elsewhere.next()).toEqual({ messageId: null });
    const chat = await post("alice", "community", "Hello everyone");
    expect(await bob.next()).toEqual({ messageId: chat.id });
    expect(await alice.next(500)).toBe("timeout");
    const announcement = await post("owner", "announcements", "News");
    expect(await bob.next()).toEqual({ messageId: announcement.id });
    expect(await alice.next()).toEqual({ messageId: announcement.id });
    expect(await elsewhere.next(500)).toBe("timeout");
    expect(bob.received).not.toContain("Hello everyone");
    // A retry of the same message is not a new arrival.
    const key = randomUUID();
    const send = () => f.app.request(`/api/communities/${f.communityId}/chat/community/messages`, {
      cookie: f.cookies.alice, headers: { "idempotency-key": key }, json: { body: "Once" },
    });
    const first = chatMessageSchema.parse(await (await send()).json());
    expect(await bob.next()).toEqual({ messageId: first.id });
    expect((await send()).status).toBe(201);
    expect(await bob.next(500)).toBe("timeout");
  } finally {
    await Promise.all([bob.cancel(), alice.cancel(), elsewhere.cancel()]);
  }
});

it("sends no arrival for automated notices", async () => {
  const bob = await subscribe("bob");
  try {
    await bob.next();
    f.app.db.transaction((tx) => recordMemberJoined(tx, f.communityId, f.member("carol").id, new Date()), { behavior: "immediate" });
    setSwitches(f.app, f.communityId, { "daily-tip": "on", "daily-roundup": "on" });
    expect(f.app.publishDueScheduledPosts(new Date("2040-01-15T12:00:00Z"))).toBe(1);
    expect(await bob.next(500)).toBe("timeout");
    setSwitches(f.app, f.communityId, {});
  } finally {
    await bob.cancel();
  }
});

it("sends a direct message only to the other participant, and not when they muted the conversation", async () => {
  const id = await f.between("alice", "bob");
  const alice = await subscribe("alice");
  const bob = await subscribe("bob");
  const carol = await subscribe("carol");
  try {
    for (const stream of [alice, bob, carol]) await stream.next();
    const sent = await f.message(await f.send("alice", id, "Private words"));
    expect(await bob.next()).toEqual({ messageId: sent.id });
    expect(await alice.next(500)).toBe("timeout");
    expect(await carol.next(500)).toBe("timeout");
    // Edits, reactions, and removals make no sound.
    expect((await f.app.request(f.base() + `/${id}/messages/${sent.id}`, { cookie: f.cookies.alice, json: { body: "Edited", expectedVersion: 1, operationKey: randomUUID() }, method: "PATCH" })).status).toBe(200);
    expect((await f.app.request(f.base() + `/${id}/messages/${sent.id}/reactions`, {
      cookie: f.cookies.bob, json: { emoji: "like", active: true, operationKey: randomUUID() }, method: "PUT",
    })).status).toBe(200);
    expect(await bob.next(500)).toBe("timeout");
    expect((await f.app.request(f.base() + `/${id}/mute`, { cookie: f.cookies.bob, method: "PUT" })).status).toBe(200);
    await f.message(await f.send("alice", id, "While muted"));
    expect(await bob.next(500)).toBe("timeout");
    // The other direction still reaches Alice, who has not muted.
    const reply = await f.message(await f.send("bob", id, "Reply"));
    expect(await alice.next()).toEqual({ messageId: reply.id });
    expect(carol.received).not.toContain(sent.id);
    expect(carol.received).not.toContain(id);
  } finally {
    await Promise.all([alice.cancel(), bob.cancel(), carol.cancel()]);
  }
});

it("closes when the membership ends", async () => {
  const dave = await subscribe("dave");
  try {
    await dave.next();
    f.setStatus("dave", "suspended");
    await post("alice", "community", "After suspension");
    expect(await dave.next()).toBe("closed");
    expect((await f.app.request(path(), { cookie: f.cookies.dave })).status).toBe(404);
  } finally {
    f.setStatus("dave", "active");
    await dave.cancel().catch(() => undefined);
  }
});
