import { randomUUID } from "node:crypto";
import { Module, NotFoundException } from "@nestjs/common";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { replyPageSchema, replySchema, threadDetailSchema, threadListItemSchema, threadPageSchema, threadSchema } from "#discussions/contracts";
import { MESSAGE_PHOTOS } from "#messaging/api";
import type { MessagePhotos } from "#messaging/api";
import { openFeatureTestApp } from "#platform/api-testing";
import type { FeatureTestApp } from "#platform/api-testing";
import { community, communityLogo, membership } from "#platform/api/schema";
import { ConversationsModule } from "./conversations.module.js";
import { reply, thread, threadOutcome } from "./schema.js";

// These specs cannot import Chat, so photos are stood in for by a store that has none: no upload exists and no photo is ever found.
// Photos in this feature are tested with Chat's real store in apps/api/src/chat/photos-everywhere.spec.ts.
const noPhotos: MessagePhotos = {
  claim() { throw new NotFoundException({ code: "CHAT_PHOTO_NOT_FOUND" }); },
  claimedPhotoId: () => null,
  size: () => null,
  release() { /* nothing to release */ },
  sweep: () => Promise.resolve(),
  enabled: () => false,
};

@Module({ providers: [{ provide: MESSAGE_PHOTOS, useValue: noPhotos }], exports: [MESSAGE_PHOTOS] })
class NoPhotosModule {}

let app: FeatureTestApp;
let cookie: string;
let outsider: string;
let first: string;
let second: string;
let third: string;
let fourth: string;
let fifth: string;
let member: string;
let memberId: string;

beforeAll(async () => {
  app = await openFeatureTestApp((db, auth) => [ConversationsModule.register(db, auth, { module: NoPhotosModule })]);
  const author = app.register("author@example.test");
  app.register("outsider@example.test");
  const memberAccount = app.register("member@example.test");
  cookie = app.signIn("author@example.test");
  outsider = app.signIn("outsider@example.test");
  member = app.signIn("member@example.test");
  first = app.createCommunity(author, "First room", "First profile");
  second = app.createCommunity(author, "Second room", "Second profile");
  third = app.createCommunity(author, "Third room", "Third profile");
  fourth = app.createCommunity(author, "Fourth room", "Fourth profile");
  fifth = app.createCommunity(author, "Fifth room", "Fifth profile");
  memberId = app.join(first, memberAccount, "Member profile");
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
  expect(threadDetailSchema.parse(await loaded.json())).toEqual({ ...topic, canSetOutcome: true, outcome: null, photosEnabled: true });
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

async function addReply(communityId: string, threadId: string, body = "Reply text") {
  const response = await app.request(path(communityId) + "/" + threadId + "/replies", { cookie, headers: { "idempotency-key": randomUUID() }, json: { body } });
  expect(response.status).toBe(201);
  return replySchema.parse(await response.json());
}

async function postReply(communityId: string, threadId: string, body: string, as = cookie) {
  const response = await app.request(path(communityId) + "/" + threadId + "/replies", { cookie: as, headers: { "idempotency-key": randomUUID() }, json: { body } });
  expect(response.status).toBe(201);
  return replySchema.parse(await response.json());
}

async function listThreads(communityId: string, cursor?: string) {
  const response = await app.request(path(communityId) + (cursor ? "?cursor=" + cursor : ""), { cookie });
  expect(response.status).toBe(200);
  return threadPageSchema.parse(await response.json());
}

function seedThreads(communityId: string, count: number, createdAt: Date) {
  const author = app.db.select().from(membership).where(eq(membership.communityId, communityId)).get();
  if (!author) throw new Error("Missing test author");
  const rows = Array.from({ length: count }, (_, index) => ({
    id: randomUUID(), communityId, authorId: author.id, title: "Seeded " + index, body: "Text", createdAt,
  }));
  app.db.insert(thread).values(rows).run();
  return { author, rows };
}

it("sorts by latest activity and reports reply counts immediately", async () => {
  const older = await createThread(fourth, "Older topic");
  const newer = await createThread(fourth, "Newer topic");
  const before = await listThreads(fourth);
  expect(before.items.map(({ id }) => id)).toEqual([newer.id, older.id]);
  expect(before.items.map(({ replyCount }) => replyCount)).toEqual([0, 0]);
  expect(before.items.every((item) => item.lastActivityAt === item.createdAt)).toBe(true);
  const answer = await addReply(fourth, older.id);
  const after = await listThreads(fourth);
  expect(after.items.map(({ id }) => id)).toEqual([older.id, newer.id]);
  expect(after.items[0]).toMatchObject({ replyCount: 1, lastActivityAt: answer.createdAt, createdAt: older.createdAt });
  expect(after.items[1]).toMatchObject({ replyCount: 0, lastActivityAt: newer.createdAt });
  expect(after.nextCursor).toBeNull();
  const foreign = await createThread(first, "Foreign topic");
  await addReply(first, foreign.id);
  expect((await listThreads(fourth)).items.map(({ id }) => id)).toEqual([older.id, newer.id]);
});

it("pages equal timestamps without gaps or duplicates", async () => {
  const now = new Date();
  const { author, rows } = seedThreads(third, 25, now);
  const withReplies = rows.slice(0, 5);
  app.db.insert(reply).values(withReplies.map(({ id }) => ({ id: randomUUID(), communityId: third, authorId: author.id, threadId: id, body: "Reply", createdAt: now }))).run();
  const page1 = await listThreads(third);
  expect(page1.items).toHaveLength(20);
  expect(page1.nextCursor).toMatch(/^\d+_[0-9a-f-]{36}$/);
  const page2 = await listThreads(third, page1.nextCursor ?? "");
  expect(page2.items).toHaveLength(5);
  expect(page2.nextCursor).toBeNull();
  const ids = [...page1.items, ...page2.items].map(({ id }) => id);
  expect(new Set(ids).size).toBe(25);
  expect(ids).toEqual(expect.arrayContaining(rows.map(({ id }) => id)));
});

it("keeps one snapshot while paging through later activity", async () => {
  const now = new Date(Date.now() - 60_000);
  const { rows } = seedThreads(fifth, 25, now);
  const originalIds = new Set(app.db.select({ id: thread.id }).from(thread).where(eq(thread.communityId, fifth)).all().map(({ id }) => id));
  const page1 = await listThreads(fifth);
  expect(page1.items).toHaveLength(20);
  const cursor = page1.nextCursor ?? "";
  const seenId = page1.items[5]?.id ?? "";
  const unseen = rows.find(({ id }) => !page1.items.some((item) => item.id === id));
  if (!unseen) throw new Error("Missing unseen topic");
  await addReply(fifth, unseen.id);
  await addReply(fifth, seenId);
  const fresh = await createThread(fifth, "Brand new topic");
  const page2 = await listThreads(fifth, cursor);
  const ids = [...page1.items, ...page2.items].map(({ id }) => id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(new Set(ids)).toEqual(originalIds);
  expect(ids).not.toContain(fresh.id);
  expect(page2.items.every(({ replyCount }) => replyCount === 0)).toBe(true);
  expect(page2.nextCursor).toBeNull();
  const reloaded = await listThreads(fifth);
  expect(reloaded.items.slice(0, 3).map(({ id }) => id)).toEqual(expect.arrayContaining([seenId, unseen.id, fresh.id]));
  expect(reloaded.items.find(({ id }) => id === seenId)?.replyCount).toBe(1);
});

it("rejects malformed, bare, foreign, and newer list cursors", async () => {
  const topic = await createThread(fourth, "Cursor topic");
  const foreign = await createThread(third, "Foreign cursor topic");
  const asOf = topic.createdAt ? Date.parse(topic.createdAt) : 0;
  const bad = [topic.id, "abc", "12_not-a-uuid", "_" + topic.id, asOf + "_" + foreign.id, (asOf - 10_000) + "_" + topic.id];
  for (const cursor of bad) {
    const response = await app.request(path(fourth) + "?cursor=" + cursor, { cookie });
    expect(response.status).toBe(400);
  }
  expect((await app.request(path(fourth) + "?cursor=" + asOf + "_" + topic.id, { cookie })).status).toBe(200);
  expect(threadListItemSchema.safeParse(topic).success).toBe(false);
});

it("returns promptly when the newest activity is dated in the future", async () => {
  const { rows } = seedThreads(fifth, 21, new Date(Date.now() + 3_600_000));
  const started = Date.now();
  const page1 = await listThreads(fifth);
  expect(Date.now() - started).toBeLessThan(5_000);
  expect(page1.items).toHaveLength(20);
  expect(page1.nextCursor).not.toBeNull();
  expect(rows.map(({ id }) => id)).toEqual(expect.arrayContaining(page1.items.map(({ id }) => id)));
});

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
  expect(threadDetailSchema.parse(await set.json())).toEqual({ ...topic, canSetOutcome: true, outcome: answer, photosEnabled: true });
  expect(await detail(first, topic.id, member)).toEqual({ ...topic, canSetOutcome: false, outcome: answer, photosEnabled: true });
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

const switches = (communityId: string, value: object) =>
  app.db.update(community).set({ featureSwitches: JSON.stringify(value) }).where(eq(community.id, communityId)).run();

it("answers 404 like a missing community on every endpoint while Discussions is off, and returns the topic when it is on again", async () => {
  const topic = await createThread(fifth, "Kept while off");
  const answer = await postReply(fifth, topic.id, "Kept reply");
  const attempts = (id: string) => [
    app.request(path(id), { cookie }),
    app.request(path(id), { cookie, headers: { "idempotency-key": randomUUID() }, json: { title: "Nope", body: "Nope" } }),
    app.request(path(id) + "/" + topic.id, { cookie }),
    app.request(path(id) + "/" + topic.id + "/outcome", { cookie, method: "PUT", json: { replyId: answer.id } }),
    app.request(path(id) + "/" + topic.id + "/replies", { cookie }),
    app.request(path(id) + "/" + topic.id + "/replies", { cookie, headers: { "idempotency-key": randomUUID() }, json: { body: "Nope" } }),
  ];
  switches(fifth, { discussions: "off" });
  try {
    const missing = await app.request(path(randomUUID()), { cookie });
    for (const response of await Promise.all(attempts(fifth))) {
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual(await missing.clone().json());
    }
  } finally {
    switches(fifth, {});
  }
  expect((await detail(fifth, topic.id)).title).toBe("Kept while off");
  expect(replyPageSchema.parse(await (await app.request(path(fifth) + "/" + topic.id + "/replies", { cookie })).json()).items).toEqual([answer]);
});

it("hides photos and refuses new ones while Photos in Discussions is off, and says so", async () => {
  const topic = await createThread(fourth, "Photo switch");
  const refused = async () => app.request(path(fourth), { cookie, headers: { "idempotency-key": randomUUID() }, json: { title: "With photo", body: "Text", photoId: randomUUID() } });
  expect((await detail(fourth, topic.id)).photosEnabled).toBe(true);
  expect((await refused()).status).toBe(404);
  switches(fourth, { "discussion-photos": "off" });
  try {
    expect((await detail(fourth, topic.id)).photosEnabled).toBe(false);
    expect(threadPageSchema.parse(await (await app.request(path(fourth), { cookie })).json()).photosEnabled).toBe(false);
    const response = await refused();
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "CHAT_PHOTOS_DISABLED" });
    const reply = await app.request(path(fourth) + "/" + topic.id + "/replies", { cookie, headers: { "idempotency-key": randomUUID() }, json: { body: "Text", photoId: randomUUID() } });
    expect(reply.status).toBe(403);
    expect((await createThread(fourth, "Still works without a photo")).photo).toBeNull();
  } finally {
    switches(fourth, {});
  }
});
