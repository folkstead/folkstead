import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { replyPageSchema, replySchema, threadDetailSchema, threadPageSchema, threadSchema } from "../../../../libs/contracts/src/conversation.js";
import { communityLogo, membership, reply, thread, threadOutcome, user } from "../db/schema.js";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";

let app: TestApp;
let cookie: string;
let outsider: string;
let first: string;
let second: string;
let member: string;
let memberId: string;

beforeAll(async () => {
  app = await openTestApp();
  await app.register("author@example.test");
  await app.register("outsider@example.test");
  await app.register("member@example.test");
  cookie = await app.signIn("author@example.test");
  outsider = await app.signIn("outsider@example.test");
  member = await app.signIn("member@example.test");
  async function create(name: string, displayName: string) {
    const response = await app.request("/api/communities", {
      cookie, headers: { "idempotency-key": randomUUID() }, json: { name, purpose: "Shared conversation", guidelines: "Respect everyone.", displayName, theme: "grove" },
    });
    expect(response.status).toBe(201);
    return communitySchema.parse(await response.json()).id;
  }
  first = await create("First room", "First profile");
  second = await create("Second room", "Second profile");
  const account = app.db.select().from(user).where(eq(user.email, "member@example.test")).get();
  if (!account) throw new Error("Missing member account");
  memberId = randomUUID();
  app.db.insert(membership).values({
    id: memberId, communityId: first, accountId: account.id, displayName: "Member profile", role: "member", createdAt: new Date(),
  }).run();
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
  expect(threadDetailSchema.parse(await loaded.json())).toEqual({ ...topic, canSetOutcome: true, outcome: null });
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

async function postReply(communityId: string, threadId: string, body: string, as = cookie) {
  const response = await app.request(path(communityId) + "/" + threadId + "/replies", { cookie: as, headers: { "idempotency-key": randomUUID() }, json: { body } });
  expect(response.status).toBe(201);
  return replySchema.parse(await response.json());
}

function setOutcome(communityId: string, threadId: string, json: object, as = cookie) {
  return app.request(path(communityId) + "/" + threadId + "/outcome", { method: "PUT", cookie: as, json });
}

async function detail(communityId: string, threadId: string, as = cookie) {
  const response = await app.request(path(communityId) + "/" + threadId, { cookie: as });
  expect(response.status).toBe(200);
  return threadDetailSchema.parse(await response.json());
}

const outcomeRows = (threadId: string) => app.db.select().from(threadOutcome).where(eq(threadOutcome.threadId, threadId)).all();

it("lets the topic author mark, replace, and clear the outcome", async () => {
  const topic = await createThread(first, "Outcome topic");
  const answer = await postReply(first, topic.id, "Meet on Friday", member);
  const other = await postReply(first, topic.id, "Meet on Saturday");
  const set = await setOutcome(first, topic.id, { replyId: answer.id });
  expect(set.status).toBe(200);
  expect(threadDetailSchema.parse(await set.json())).toEqual({ ...topic, canSetOutcome: true, outcome: answer });
  expect(await detail(first, topic.id, member)).toEqual({ ...topic, canSetOutcome: false, outcome: answer });
  expect((await setOutcome(first, topic.id, { replyId: answer.id })).status).toBe(200);
  expect(outcomeRows(topic.id)).toHaveLength(1);
  const replaced = await setOutcome(first, topic.id, { replyId: other.id });
  expect(threadDetailSchema.parse(await replaced.json()).outcome).toEqual(other);
  expect(outcomeRows(topic.id)).toHaveLength(1);
  const cleared = await setOutcome(first, topic.id, { replyId: null });
  expect(cleared.status).toBe(200);
  expect(threadDetailSchema.parse(await cleared.json()).outcome).toBeNull();
  expect((await setOutcome(first, topic.id, { replyId: null })).status).toBe(200);
  expect(outcomeRows(topic.id)).toHaveLength(0);
  expect((await postReply(first, topic.id, "Still open")).body).toBe("Still open");
});

it("rejects outcome changes from other members, outsiders, and an inactive author", async () => {
  const topic = await createThread(first, "Guarded outcome");
  const authorId = app.db.select({ authorId: thread.authorId }).from(thread).where(eq(thread.id, topic.id)).get()?.authorId;
  const answer = await postReply(first, topic.id, "Answer");
  const denied = await setOutcome(first, topic.id, { replyId: answer.id }, member);
  expect(denied.status).toBe(404);
  expect(await denied.json()).toMatchObject({ code: "THREAD_NOT_FOUND" });
  expect(outcomeRows(topic.id)).toHaveLength(0);
  expect((await setOutcome(first, topic.id, { replyId: answer.id }, outsider)).status).toBe(404);
  expect((await setOutcome(first, topic.id, { replyId: answer.id })).status).toBe(200);
  expect((await setOutcome(first, topic.id, { replyId: null }, member)).status).toBe(404);
  expect((await detail(first, topic.id)).outcome).toEqual(answer);
  try {
    for (const status of ["suspended", "revoked"] as const) {
      app.db.update(membership).set({ status }).where(eq(membership.id, authorId ?? "")).run();
      expect((await setOutcome(first, topic.id, { replyId: null })).status).toBe(404);
      expect((await detail(first, topic.id, member)).outcome).toEqual(answer);
    }
  } finally {
    app.db.update(membership).set({ status: "active" }).where(eq(membership.communityId, first)).run();
  }
});

it("answers identically for missing and foreign replies", async () => {
  const topic = await createThread(first, "Reply scope");
  const sibling = await createThread(first, "Sibling topic");
  const foreignTopic = await createThread(second, "Elsewhere");
  const bodies = [];
  for (const replyId of [(await postReply(first, sibling.id, "Next door")).id, (await postReply(second, foreignTopic.id, "Far away")).id, randomUUID()]) {
    const response = await setOutcome(first, topic.id, { replyId });
    expect(response.status).toBe(404);
    bodies.push(await response.json());
  }
  expect(bodies[0]).toMatchObject({ code: "REPLY_NOT_FOUND" });
  expect(bodies[1]).toEqual(bodies[0]);
  expect(bodies[2]).toEqual(bodies[0]);
  expect(outcomeRows(topic.id)).toHaveLength(0);
});

it("validates outcome requests", async () => {
  const topic = await createThread(first, "Validation");
  const answer = await postReply(first, topic.id, "Answer");
  for (const json of [{}, { replyId: "not-a-uuid" }, { replyId: answer.id, extra: true }]) {
    expect((await setOutcome(first, topic.id, json)).status).toBe(400);
  }
});

it("enforces outcome integrity in the database", async () => {
  const topic = await createThread(first, "Integrity");
  const sibling = await createThread(first, "Integrity sibling");
  const foreign = await createThread(second, "Integrity foreign");
  const answer = await postReply(first, topic.id, "Answer");
  const siblingReply = await postReply(first, sibling.id, "Sibling answer");
  const foreignReply = await postReply(second, foreign.id, "Foreign answer");
  const insert = (communityId: string, threadId: string, replyId: string) => () =>
    app.db.insert(threadOutcome).values({ communityId, threadId, replyId }).run();
  expect(insert(first, topic.id, siblingReply.id)).toThrow(/FOREIGN KEY/);
  expect(insert(first, topic.id, foreignReply.id)).toThrow(/FOREIGN KEY/);
  expect(insert(second, topic.id, answer.id)).toThrow(/FOREIGN KEY/);
  insert(first, topic.id, answer.id)();
  const next = await postReply(first, topic.id, "Another");
  expect(insert(first, topic.id, next.id)).toThrow(/UNIQUE|PRIMARY KEY/);
});

it("keeps the reply author's name on the outcome after suspension", async () => {
  const topic = await createThread(first, "Suspended answerer");
  const answer = await postReply(first, topic.id, "Answer", member);
  expect((await setOutcome(first, topic.id, { replyId: answer.id })).status).toBe(200);
  try {
    app.db.update(membership).set({ status: "suspended" }).where(eq(membership.id, memberId)).run();
    expect((await detail(first, topic.id)).outcome?.authorDisplayName).toBe("Member profile");
  } finally {
    app.db.update(membership).set({ status: "active" }).where(eq(membership.id, memberId)).run();
  }
});

it("does not let an author set outcomes across their own communities", async () => {
  const topicA = await createThread(first, "Topic in A");
  const replyA = await postReply(first, topicA.id, "Answer in A");
  const topicB = await createThread(second, "Topic in B");
  const replyB = await postReply(second, topicB.id, "Answer in B");
  expect((await setOutcome(first, topicA.id, { replyId: replyA.id })).status).toBe(200);
  const wrongPath = await setOutcome(second, topicA.id, { replyId: null });
  expect(wrongPath.status).toBe(404);
  expect(await wrongPath.json()).toMatchObject({ code: "THREAD_NOT_FOUND" });
  expect((await detail(first, topicA.id)).outcome).toEqual(replyA);
  const foreignReply = await setOutcome(second, topicB.id, { replyId: replyA.id });
  expect(foreignReply.status).toBe(404);
  expect(await foreignReply.json()).toMatchObject({ code: "REPLY_NOT_FOUND" });
  expect(outcomeRows(topicB.id)).toHaveLength(0);
  expect((await setOutcome(second, topicB.id, { replyId: replyB.id })).status).toBe(200);
});
