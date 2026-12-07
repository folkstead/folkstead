import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { replyPageSchema, replySchema, threadPageSchema, threadSchema } from "../../../../libs/contracts/src/conversation.js";
import { communityLogo, membership, reply, thread } from "../db/schema.js";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";

let app: TestApp;
let cookie: string;
let outsider: string;
let first: string;
let second: string;

beforeAll(async () => {
  app = await openTestApp();
  await app.register("author@example.test");
  await app.register("outsider@example.test");
  cookie = await app.signIn("author@example.test");
  outsider = await app.signIn("outsider@example.test");
  async function create(name: string, displayName: string) {
    const response = await app.request("/api/communities", {
      cookie, headers: { "idempotency-key": randomUUID() }, json: { name, purpose: "Shared conversation", guidelines: "Respect everyone.", displayName, theme: "grove" },
    });
    expect(response.status).toBe(201);
    return communitySchema.parse(await response.json()).id;
  }
  first = await create("First room", "First profile");
  second = await create("Second room", "Second profile");
});
afterAll(async () => app?.close());

const path = (id: string) => "/api/communities/" + id + "/threads";

async function createThread(communityId: string, title: string, body = "Conversation text") {
  const response = await app.request(path(communityId), { cookie, headers: { "idempotency-key": randomUUID() }, json: { title, body } });
  expect(response.status).toBe(201);
  return threadSchema.parse(await response.json());
}

it("persists plain-text topics and replies under the local membership", async () => {
  const spoofed = await app.request(path(first), { cookie, headers: { "idempotency-key": randomUUID() }, json: { title: "Spoof", body: "Test", authorId: "other account" } });
  expect(spoofed.status).toBe(400);
  const body = '<script>alert("text")</script>';
  const topic = await createThread(first, "First topic", body);
  expect(topic).toMatchObject({ title: "First topic", body, authorDisplayName: "First profile" });
  const another = await createThread(second, "Second topic");
  expect(another.authorDisplayName).toBe("Second profile");
  const replyResponse = await app.request(path(first) + "/" + topic.id + "/replies", { cookie, headers: { "idempotency-key": randomUUID() }, json: { body: "A careful reply" } });
  expect(replyResponse.status).toBe(201);
  const answer = replySchema.parse(await replyResponse.json());
  expect(answer).toMatchObject({ body: "A careful reply", authorDisplayName: "First profile" });
  const loaded = await app.request(path(first) + "/" + topic.id, { cookie });
  expect(await loaded.json()).toEqual(topic);
  const replies = await app.request(path(first) + "/" + topic.id + "/replies", { cookie });
  expect(replyPageSchema.parse(await replies.json()).items).toEqual([answer]);
});

it("conceals foreign resources and blocks suspended or revoked memberships", async () => {
  const topic = await createThread(first, "Private topic");
  expect((await app.request(path(first) + "/" + topic.id, { cookie: outsider })).status).toBe(404);
  expect((await app.request(path(second) + "/" + topic.id, { cookie })).status).toBe(404);
  expect((await app.request(path(second) + "/" + topic.id + "/replies", { cookie })).status).toBe(404);
  expect((await app.request(path(second) + "/" + topic.id + "/replies", { cookie, headers: { "idempotency-key": randomUUID() }, json: { body: "No access" } })).status).toBe(404);
  expect((await app.request(path(second) + "?cursor=" + topic.id, { cookie })).status).toBe(400);
  try {
    for (const status of ["suspended", "revoked"] as const) {
      app.db.update(membership).set({ status }).where(eq(membership.communityId, first)).run();
      expect((await app.request(path(first), { cookie })).status).toBe(404);
      expect((await app.request(path(first) + "/" + topic.id + "/replies", { cookie })).status).toBe(404);
    }
  } finally {
    app.db.update(membership).set({ status: "active" }).where(eq(membership.communityId, first)).run();
  }
});

it("bounds pagination, including stable ordering when timestamps match", async () => {
  const author = app.db.select().from(membership).where(eq(membership.communityId, second)).get();
  if (!author) throw new Error("Missing test author");
  const now = new Date();
  const seeded = Array.from({ length: 25 }, (_, index) => ({
    id: randomUUID(), communityId: second, authorId: author.id, title: "Page entry " + index, body: "Text", createdAt: now,
  }));
  app.db.insert(thread).values(seeded).run();
  const page1 = threadPageSchema.parse(await (await app.request(path(second), { cookie })).json());
  expect(page1.items).toHaveLength(20);
  expect(page1.nextCursor).not.toBeNull();
  const page2 = threadPageSchema.parse(await (await app.request(path(second) + "?cursor=" + page1.nextCursor, { cookie })).json());
  expect(page2.nextCursor).toBeNull();
  const ids = [...page1.items, ...page2.items].map(({ id }) => id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids).toEqual(expect.arrayContaining(seeded.map(({ id }) => id)));
  const target = seeded.at(0);
  if (!target) throw new Error("Missing paginated thread");
  app.db.insert(reply).values(seeded.map(() => ({ id: randomUUID(), communityId: second, authorId: author.id, threadId: target.id, body: "Reply", createdAt: now }))).run();
  const replyPath = path(second) + "/" + target.id + "/replies";
  const replies1 = replyPageSchema.parse(await (await app.request(replyPath, { cookie })).json());
  const replies2 = replyPageSchema.parse(await (await app.request(replyPath + "?cursor=" + replies1.nextCursor, { cookie })).json());
  expect(replies1.items).toHaveLength(20);
  expect(replies2.items).toHaveLength(5);
  expect(new Set([...replies1.items, ...replies2.items].map(({ id }) => id)).size).toBe(25);
});

it("enforces cross-community references in SQLite directly", async () => {
  const foreignAuthor = app.db.select().from(membership).where(eq(membership.communityId, second)).get();
  const local = app.db.select().from(membership).where(eq(membership.communityId, first)).get();
  if (!foreignAuthor || !local) throw new Error("Missing community membership");
  const topic = await createThread(second, "Foreign thread");
  const base = { id: randomUUID(), communityId: first, authorId: foreignAuthor.id, body: "Text", createdAt: new Date() };
  expect(() => app.db.insert(thread).values({ ...base, title: "Cross-community author" }).run()).toThrow(/FOREIGN KEY/);
  expect(() => app.db.insert(reply).values({ ...base, authorId: local.id, threadId: topic.id }).run()).toThrow(/FOREIGN KEY/);
  expect(() => app.db.insert(reply).values({ ...base, communityId: second, authorId: local.id, threadId: topic.id }).run()).toThrow(/FOREIGN KEY/);
  expect(() => app.db.insert(communityLogo).values({ communityId: first, storageKey: randomUUID(), uploaderId: foreignAuthor.id }).run()).toThrow(/FOREIGN KEY/);
});

it("replays thread and reply creation and restricts operation keys to the current author and scope", async () => {
  const key = randomUUID();
  const headers = { "idempotency-key": key };
  const send = (url: string, json: object, actor = cookie) => app.request(url, { cookie: actor, json, headers });
  const content = { title: "Only one topic", body: "One logical draft" };
  const opened = threadSchema.parse(await (await send(path(first), content)).json());
  const retried = threadSchema.parse(await (await send(path(first), content)).json());
  expect(retried).toEqual(opened);
  expect((await send(path(first), { ...content, title: "Different topic" })).status).toBe(409);
  expect((await send(path(first), content, outsider)).status).toBe(404);
  const independent = threadSchema.parse(await (await send(path(second), content)).json());
  expect(independent.id).not.toBe(opened.id);
  const replies = path(first) + "/" + opened.id + "/replies";
  const replyPairs = await Promise.all([send(replies, { body: "One logical reply" }), send(replies, { body: "One logical reply" })]);
  expect(replyPairs.map((response) => response.status)).toEqual([201, 201]);
  const [original, replay] = await Promise.all(replyPairs.map(async (response) => replySchema.parse(await response.json())));
  expect(replay).toEqual(original);
  expect((await send(replies, { body: "Changed reply" })).status).toBe(409);
  const otherThread = await createThread(first, "Other topic");
  const otherReply = replySchema.parse(await (await send(path(first) + "/" + otherThread.id + "/replies", { body: "One logical reply" })).json());
  expect(otherReply.id).not.toBe(original?.id);
});
