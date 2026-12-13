import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeAll, expect, it } from "vitest";
import { communityTabs } from "../../../../libs/contracts/src/areas.js";
import { chatMessageSchema, chatPageSchema, chatPhotoUploadSchema } from "../../../../libs/contracts/src/chat.js";
import { communityHomeSchema } from "#communities/contracts";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { replyPageSchema, replySchema, threadDetailSchema, threadPageSchema, threadSchema } from "#discussions/contracts";
import { storedFeatureSwitches } from "#platform/api";
import { community } from "#platform/api/schema";
import { chatMessage } from "../db/schema.js";
import { openDirectFixture } from "../testing/direct-messages.js";
import type { DirectFixture, DirectName } from "../testing/direct-messages.js";

// What turning Discussions, or Photos in Discussions, off or locking it reaches, with the whole app. The switch itself is tested in libs/communities/api.
let f: DirectFixture;
let a = "";
let b = "";

beforeAll(async () => {
  f = await openDirectFixture("discussions-switch");
  a = f.communityId;
  b = f.otherCommunityId;
});
afterAll(async () => f?.close());

const jpeg = () => sharp({ create: { width: 40, height: 20, channels: 3, background: { r: 30, g: 120, b: 200 } } }).jpeg().toBuffer();
const threadsOf = (id: string) => `/api/communities/${id}/threads`;
const chatOf = (id: string) => `/api/communities/${id}/chat/community/messages`;
const slugOf = (id: string) => f.app.db.select({ slug: community.slug }).from(community).where(eq(community.id, id)).get()?.slug ?? "";
const photosChoice = (id: string) => {
  const row = f.app.db.select().from(community).where(eq(community.id, id)).get();
  return row ? storedFeatureSwitches(row)["discussion-photos"] : undefined;
};

async function setFeature(id: string, feature: "discussions" | "discussion-photos", mode: "on" | "off", expectedMode: "on" | "off") {
  // "other" owns the second community.
  const cookie = id === b ? f.cookies.other : f.cookies.owner;
  const response = await f.app.request(`/api/communities/${id}/features/${feature}`, { method: "PATCH", cookie, json: { mode, expectedMode } });
  expect(response.status).toBe(200);
}

async function staffAccess(id: string, availability: object, expected: object) {
  const response = await f.app.request(`/api/staff/communities/${id}/access`, {
    method: "PATCH", cookie: f.cookies.staff, json: { plan: "standard", availability, expected: { plan: "standard", availability: expected } },
  });
  expect(response.status).toBe(200);
}

const featuresOf = async (id: string, name: DirectName = "alice") =>
  communitySchema.parse(await (await f.app.request(`/api/communities/${slugOf(id)}`, { cookie: f.cookies[name] })).json()).features;

interface Call { method?: string; path: string; json?: object; body?: Uint8Array<ArrayBuffer> }
function call(name: DirectName, { method, path, json, body }: Call) {
  const headers: Record<string, string> = { "idempotency-key": randomUUID() };
  if (body) headers["content-type"] = "image/jpeg";
  return f.app.request(path, { cookie: f.cookies[name], headers, ...(method ? { method } : {}), ...(json ? { json } : {}), ...(body ? { body } : {}) });
}

async function stage(id: string, name: DirectName) {
  const response = await call(name, { path: threadsOf(id) + "/photos", body: new Uint8Array(await jpeg()) });
  expect(response.status).toBe(201);
  return chatPhotoUploadSchema.parse(await response.json()).id;
}

/** A topic with a photo, and a reply to it with a photo, in community `id`. */
async function seed(id: string, title: string, author: DirectName = "alice", replier: DirectName = "bob") {
  const created = await call(author, { path: threadsOf(id), json: { title, body: "Body of " + title, photoId: await stage(id, author) } });
  expect(created.status).toBe(201);
  const topic = threadSchema.parse(await created.json());
  const replied = await call(replier, { path: `${threadsOf(id)}/${topic.id}/replies`, json: { body: "Reply to " + title, photoId: await stage(id, replier) } });
  expect(replied.status).toBe(201);
  return { topic, reply: replySchema.parse(await replied.json()) };
}

// Every Discussions endpoint, as `name` would call it.
const endpoints = (id: string, topicId: string, replyId: string, answerId: string): Call[] => [
  { path: threadsOf(id) },
  { path: threadsOf(id), json: { title: "Nope", body: "Nope" } },
  { path: `${threadsOf(id)}/${topicId}` },
  { method: "PUT", path: `${threadsOf(id)}/${topicId}/outcome`, json: { replyId: answerId } },
  { path: `${threadsOf(id)}/${topicId}/replies` },
  { path: `${threadsOf(id)}/${topicId}/replies`, json: { body: "Nope" } },
  { path: threadsOf(id) + "/photos", body: new Uint8Array([255, 216, 255]) },
  { path: `${threadsOf(id)}/${topicId}/photo` },
  { path: `${threadsOf(id)}/${topicId}/replies/${replyId}/photo` },
];

/** Every endpoint answers 404 with the body a missing community gives the same request. */
async function expectUnavailable(id: string, topicId: string, replyId: string) {
  const asked = endpoints(id, topicId, replyId, replyId);
  const missing = endpoints(randomUUID(), topicId, replyId, replyId);
  for (const [index, request] of asked.entries()) {
    const answer = await call("alice", request);
    const expected = await call("alice", missing[index] ?? request);
    expect([request.method ?? (request.json || request.body ? "POST" : "GET"), request.path, answer.status]).toEqual([request.method ?? (request.json || request.body ? "POST" : "GET"), request.path, 404]);
    expect(await answer.json()).toEqual(await expected.json());
  }
}

async function expectIntact(id: string, topicId: string, replyId: string, photosOn = true) {
  const detail = threadDetailSchema.parse(await (await call("carol", { path: `${threadsOf(id)}/${topicId}` })).json());
  expect(detail).toMatchObject({ id: topicId, photosEnabled: photosOn, photo: photosOn ? { width: 40, height: 20 } : null });
  const replies = replyPageSchema.parse(await (await call("carol", { path: `${threadsOf(id)}/${topicId}/replies` })).json()).items;
  expect(replies.map((item) => item.id)).toEqual([replyId]);
  expect(replies[0]?.photo).toEqual(photosOn ? { width: 40, height: 20 } : null);
  expect((await call("carol", { path: `${threadsOf(id)}/${topicId}/photo` })).status).toBe(photosOn ? 200 : 404);
  expect((await call("carol", { path: `${threadsOf(id)}/${topicId}/replies/${replyId}/photo` })).status).toBe(photosOn ? 200 : 404);
}

async function share(id: string, name: DirectName, threadId: string) {
  return call(name, { path: chatOf(id), json: { threadId } });
}
const messageCount = (id: string) => f.app.db.select().from(chatMessage).where(eq(chatMessage.communityId, id)).all().length;
async function chatThread(id: string, messageId: string, name: DirectName = "carol") {
  const page = chatPageSchema.parse(await (await call(name, { path: chatOf(id) })).json());
  return page.items.find((item) => item.id === messageId)?.thread;
}

it("answers 404 on every endpoint while the owner has Discussions off, and returns everything when it is on again", async () => {
  const { topic, reply } = await seed(a, "Off by the owner");
  await expectIntact(a, topic.id, reply.id);
  await setFeature(a, "discussions", "off", "on");
  await expectUnavailable(a, topic.id, reply.id);
  expect(await featuresOf(a)).not.toContain("discussions");
  expect(await featuresOf(a)).not.toContain("discussion-photos");
  await setFeature(a, "discussions", "on", "off");
  await expectIntact(a, topic.id, reply.id);
  expect(await featuresOf(a)).toEqual(expect.arrayContaining(["discussions", "discussion-photos"]));
});

it("answers 404 the same way when staff lock Discussions, and returns everything when they release it", async () => {
  const { topic, reply } = await seed(a, "Locked by staff");
  await staffAccess(a, { discussions: "unavailable" }, {});
  try {
    await expectUnavailable(a, topic.id, reply.id);
    for (const name of ["owner", "alice"] as const) {
      const features = await featuresOf(a, name);
      expect(features).not.toContain("discussions");
      expect(features).not.toContain("discussion-photos");
    }
    // The owner's own choice is not what hides it, and cannot bring it back.
    const attempt = await f.app.request(`/api/communities/${a}/features/discussions`, { method: "PATCH", cookie: f.cookies.owner, json: { mode: "on", expectedMode: "off" } });
    expect(attempt.status).toBe(409);
  } finally {
    await staffAccess(a, {}, { discussions: "unavailable" });
  }
  await expectIntact(a, topic.id, reply.id);
});

it.each([
  ["off by the owner", async (on: boolean) => setFeature(a, "discussion-photos", on ? "on" : "off", on ? "off" : "on")],
  ["locked by staff", async (on: boolean) => staffAccess(a, on ? {} : { "discussion-photos": "unavailable" }, on ? { "discussion-photos": "unavailable" } : {})],
] as const)("hides only photos while Photos in Discussions is %s, and brings them back", async (_name, set) => {
  const { topic, reply } = await seed(a, "Photos switched " + _name);
  const photoCall = (path: string, extra: object = {}) => call("alice", { path, ...extra });
  await set(false);
  try {
    const features = await featuresOf(a);
    expect(features).toContain("discussions");
    expect(features).not.toContain("discussion-photos");
    await expectIntact(a, topic.id, reply.id, false);
    const list = threadPageSchema.parse(await (await photoCall(threadsOf(a))).json());
    expect(list.photosEnabled).toBe(false);
    expect(list.items.find(({ id }) => id === topic.id)?.photo).toBeNull();
    const missing = [randomUUID(), randomUUID()];
    for (const [path, other] of [[`${threadsOf(a)}/${topic.id}/photo`, `${threadsOf(missing[0] ?? "")}/${topic.id}/photo`], [`${threadsOf(a)}/${topic.id}/replies/${reply.id}/photo`, `${threadsOf(missing[1] ?? "")}/${topic.id}/replies/${reply.id}/photo`]] as const) {
      const hidden = await photoCall(path);
      expect(hidden.status).toBe(404);
      expect(await hidden.json()).toEqual(await (await photoCall(other)).json());
    }
    const upload = await call("alice", { path: threadsOf(a) + "/photos", body: new Uint8Array(await jpeg()) });
    expect(upload.status).toBe(404);
    // A photo staged earlier cannot be claimed, and posts without a photo still work.
    const stale = await call("alice", { path: threadsOf(a), json: { title: "With a photo", body: "x", photoId: randomUUID() } });
    expect([stale.status, await stale.json()]).toEqual([403, expect.objectContaining({ code: "CHAT_PHOTOS_DISABLED" })]);
    const staleReply = await call("alice", { path: `${threadsOf(a)}/${topic.id}/replies`, json: { body: "x", photoId: randomUUID() } });
    expect(staleReply.status).toBe(403);
    const plain = await call("alice", { path: threadsOf(a), json: { title: "No photo", body: "Still fine" } });
    expect(plain.status).toBe(201);
    expect(threadSchema.parse(await plain.json()).photo).toBeNull();
    expect((await call("bob", { path: `${threadsOf(a)}/${topic.id}/replies`, json: { body: "Plain reply" } })).status).toBe(201);
  } finally {
    await set(true);
  }
  expect((await call("carol", { path: `${threadsOf(a)}/${topic.id}/photo` })).status).toBe(200);
  expect((await call("carol", { path: `${threadsOf(a)}/${topic.id}/replies/${reply.id}/photo` })).status).toBe(200);
});

it("keeps the photos choice while Discussions is off, so turning Discussions on again restores photos", async () => {
  const { topic, reply } = await seed(a, "Parent off, photos on");
  const chosen = photosChoice(a);
  await setFeature(a, "discussions", "off", "on");
  await expectUnavailable(a, topic.id, reply.id);
  expect(photosChoice(a)).toBe(chosen);
  await setFeature(a, "discussions", "on", "off");
  expect(photosChoice(a)).toBe(chosen);
  await expectIntact(a, topic.id, reply.id);
  // And the other way round: a photos choice of Off survives the parent going off and on.
  await setFeature(a, "discussion-photos", "off", "on");
  await setFeature(a, "discussions", "off", "on");
  await setFeature(a, "discussions", "on", "off");
  await expectIntact(a, topic.id, reply.id, false);
  await setFeature(a, "discussion-photos", "on", "off");
  await expectIntact(a, topic.id, reply.id);
});

it.each([
  ["off by the owner", async (on: boolean) => setFeature(a, "discussions", on ? "on" : "off", on ? "off" : "on")],
  ["locked by staff", async (on: boolean) => staffAccess(a, on ? {} : { discussions: "unavailable" }, on ? { discussions: "unavailable" } : {})],
] as const)("refuses to share a topic into Chat while Discussions is %s, and shows an old share as unavailable", async (_name, set) => {
  const topic = threadSchema.parse(await (await call("alice", { path: threadsOf(a), json: { title: "Shared " + _name, body: "Talk" } })).json());
  const shared = chatMessageSchema.parse(await (await share(a, "bob", topic.id)).json());
  expect(shared.thread).toEqual({ available: true, id: topic.id, title: topic.title });
  const before = messageCount(a);
  await set(false);
  try {
    const refused = await share(a, "bob", topic.id);
    expect(refused.status).toBe(404);
    expect(await refused.json()).toEqual({ code: "COMMUNITY_NOT_FOUND" });
    expect(messageCount(a)).toBe(before);
    expect(await chatThread(a, shared.id)).toEqual({ available: false });
    const raw = await (await call("carol", { path: chatOf(a) })).text();
    expect(raw).not.toContain("Shared " + _name);
    // Plain messages are unaffected, and the changes feed carries the same plain form.
    expect((await call("bob", { path: chatOf(a), json: { body: "Just text" } })).status).toBe(201);
  } finally {
    await set(true);
  }
  expect(await chatThread(a, shared.id)).toEqual({ available: true, id: topic.id, title: topic.title });
  expect((await share(a, "bob", topic.id)).status).toBe(201);
});

it("keeps each community's switch to itself, and cannot share a topic across communities", async () => {
  const inB = threadSchema.parse(await (await call("alice", { path: threadsOf(b), json: { title: "Topic in B", body: "B" } })).json());
  const inA = threadSchema.parse(await (await call("alice", { path: threadsOf(a), json: { title: "Topic in A", body: "A" } })).json());
  const sharedInB = chatMessageSchema.parse(await (await share(b, "alice", inB.id)).json());
  await setFeature(a, "discussions", "off", "on");
  try {
    // B is untouched: endpoints, sharing, and its old message.
    expect((await call("bob", { path: threadsOf(b) })).status).toBe(200);
    expect((await call("bob", { path: `${threadsOf(b)}/${inB.id}` })).status).toBe(200);
    expect(await chatThread(b, sharedInB.id, "bob")).toEqual({ available: true, id: inB.id, title: "Topic in B" });
    expect((await share(b, "bob", inB.id)).status).toBe(201);
    expect(await featuresOf(b)).toContain("discussions");
    // A's topic is not reachable through B, and B's is not reachable through A.
    expect((await call("alice", { path: `${threadsOf(b)}/${inA.id}` })).status).toBe(404);
    expect((await call("alice", { path: `${threadsOf(a)}/${inB.id}` })).status).toBe(404);
  } finally {
    await setFeature(a, "discussions", "on", "off");
  }
  const count = messageCount(a);
  const crossed = await share(a, "bob", inB.id);
  expect(crossed.status).toBe(404);
  expect(await crossed.json()).toEqual({ code: "THREAD_NOT_FOUND" });
  expect(await (await share(a, "bob", randomUUID())).json()).toEqual({ code: "THREAD_NOT_FOUND" });
  expect(messageCount(a)).toBe(count);
  // Turning it off in B leaves A on.
  await setFeature(b, "discussions", "off", "on");
  try {
    expect((await call("bob", { path: threadsOf(a) })).status).toBe(200);
    expect(await chatThread(b, sharedInB.id, "bob")).toEqual({ available: false });
  } finally {
    await setFeature(b, "discussions", "on", "off");
  }
});

it("adds nothing to the tabs or Home while Discussions is off", async () => {
  const tabsOf = async (id: string, name: DirectName = "alice") => {
    const read = communitySchema.parse(await (await f.app.request(`/api/communities/${slugOf(id)}`, { cookie: f.cookies[name] })).json());
    return communityTabs(read).map(({ area }) => area);
  };
  const homeAreas = async (id: string, name: DirectName = "alice") => {
    const response = await call(name, { path: `/api/communities/${id}/home` });
    expect(response.status).toBe(200);
    return communityHomeSchema.parse(await response.json()).areas.map(({ id: area }) => area);
  };
  expect(await tabsOf(a)).toContain("discussions");
  // Discussions has no Home data of its own; its Home action comes from the area record and follows the same switch.
  expect(await homeAreas(a)).not.toContain("discussions");
  await setFeature(a, "discussions", "off", "on");
  try {
    expect(await tabsOf(a)).not.toContain("discussions");
    expect(await homeAreas(a)).not.toContain("discussions");
    expect(await featuresOf(a)).not.toContain("discussions");
    expect(await tabsOf(b)).toContain("discussions");
  } finally {
    await setFeature(a, "discussions", "on", "off");
  }
  expect(await tabsOf(a)).toContain("discussions");
});

it("does not show Discussions content to an outsider or a signed-out caller", async () => {
  const { topic } = await seed(a, "Private topic");
  expect((await call("other", { path: `${threadsOf(a)}/${topic.id}` })).status).toBe(404);
  expect((await f.app.request(`${threadsOf(a)}/${topic.id}`)).status).toBe(401);
  expect((await call("alice", { path: `${threadsOf(a)}/${topic.id}` })).status).toBe(200);
});
