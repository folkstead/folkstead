import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { chatSearchPageSchema, chatUnreadSummarySchema } from "#chat/contracts";
import { chatChangesSchema, chatMessageSchema, chatPageSchema } from "#contracts/chat";
import { threadSchema } from "#discussions/contracts";
import { thread } from "#discussions/api";
import { meetupWriteResultSchema } from "#contracts/meetup";
import { openFeatureTestApp } from "#platform/api-testing";
import type { FeatureTestApp } from "#platform/api-testing";
import { quietChatShareables } from "#messaging/api";
import { community, membership } from "#platform/api/schema";
import { chatWithSharers } from "../testing/chat-with-sharers.js";
import { chatChange, chatMessage, chatMessageThread } from "#chat/api";

let app: FeatureTestApp;
let owner: string;
let member: string;
let outsider: string;
let north: string;
let south: string;
let memberNorth: string;

beforeAll(async () => {
  app = await openFeatureTestApp(chatWithSharers);
  const [ownerAccount, memberAccount] = ["share-owner@example.test", "share-member@example.test", "share-outsider@example.test"].map((email) => app.register(email));
  if (ownerAccount === undefined || memberAccount === undefined) throw new Error("Missing accounts");
  owner = app.signIn("share-owner@example.test");
  member = app.signIn("share-member@example.test");
  outsider = app.signIn("share-outsider@example.test");
  north = app.createCommunity(ownerAccount, "North", "North owner");
  south = app.createCommunity(memberAccount, "South", "South owner");
  memberNorth = app.join(north, memberAccount, "North member");
});
afterAll(async () => app?.close());

const base = (feed = "community", id = north) => `/api/communities/${id}/chat/${feed}`;

async function topic(communityId = north, cookie = owner, title = "Garden planning") {
  const response = await app.request(`/api/communities/${communityId}/threads`, {
    cookie, headers: { "idempotency-key": randomUUID() }, json: { title, body: "How should we plan the garden?" },
  });
  expect(response.status).toBe(201);
  return threadSchema.parse(await response.json());
}

function post(json: object, cookie = member, feed = "community", communityId = north, key = randomUUID()) {
  return app.request(base(feed, communityId) + "/messages", { cookie, headers: { "idempotency-key": key }, json });
}

async function created(response: Response) {
  expect(response.status).toBe(201);
  return chatMessageSchema.parse(await response.json());
}

const shares = () => app.db.select().from(chatMessageThread).all();

it("shares a discussion, projects it to readers, and counts it as unread", async () => {
  const planning = await topic();
  const shared = await created(await post({ threadId: planning.id }));
  expect(shared).toMatchObject({ body: null, meetup: null, thread: { available: true, id: planning.id, title: "Garden planning" } });
  const page = chatPageSchema.parse(await (await app.request(base() + "/messages", { cookie: owner })).json());
  expect(page.items.find(({ id }) => id === shared.id)?.thread).toEqual(shared.thread);
  expect(page.unreadCount).toBeGreaterThanOrEqual(1);
  const summary = chatUnreadSummarySchema.parse(await (await app.request(`/api/communities/${north}/chat/unread`, { cookie: owner })).json());
  expect(summary.community).toBe(page.unreadCount);
  expect((await app.request(base() + "/read", { cookie: owner, method: "PUT", json: { sequence: shared.sequence } })).status).toBe(200);
  const read = chatUnreadSummarySchema.parse(await (await app.request(`/api/communities/${north}/chat/unread`, { cookie: owner })).json());
  expect(read.community).toBe(0);
});

it("keeps a caption with the shared discussion and quotes a caption-less share by type", async () => {
  const planning = await topic(north, owner, "Seed swap");
  const captioned = await created(await post({ body: "Worth a look", threadId: planning.id }));
  expect(captioned).toMatchObject({ body: "Worth a look", thread: { available: true, id: planning.id } });
  const bare = await created(await post({ threadId: planning.id }));
  const reply = await created(await post({ body: "Agreed", quoteMessageId: bare.id }, owner));
  expect(reply.quote?.body).toBe("Shared a discussion");
  const schedule = {
    title: "Coffee", description: "Details", localStart: "2040-01-15T15:00", planningZone: "America/New_York",
    utcOffsetMinutes: -300, durationMinutes: 60, mode: "in-person", location: "Community room",
  };
  const meetup = meetupWriteResultSchema.parse(await (await app.request(`/api/communities/${north}/meetups`, {
    cookie: owner, headers: { "idempotency-key": randomUUID() }, json: schedule,
  })).json());
  const meetupShare = await created(await post({ meetupId: meetup.id }));
  expect((await created(await post({ body: "See you", quoteMessageId: meetupShare.id }, owner))).quote?.body).toBe("Shared a Meetup");
});

it("carries a reaction and the attachment through the changes feed, and ignores topic titles in search", async () => {
  const planning = await topic(north, owner, "Zucchini glut");
  const before = chatPageSchema.parse(await (await app.request(base() + "/messages", { cookie: owner })).json());
  const shared = await created(await post({ threadId: planning.id }));
  const reacted = await app.request(base() + `/messages/${shared.id}/reactions`, {
    cookie: owner, method: "PUT", json: { emoji: "like", active: true, operationKey: randomUUID() },
  });
  expect(reacted.status).toBe(200);
  const changes = chatChangesSchema.parse(await (await app.request(base() + `/changes?after=${before.changeCursor}`, { cookie: owner })).json());
  const last = changes.changes.at(-1)?.message;
  expect(last).toMatchObject({ id: shared.id, thread: { available: true, id: planning.id }, reactions: [{ emoji: "like", count: 1 }] });
  const search = async (q: string) => chatSearchPageSchema.parse(await (await app.request(
    `/api/communities/${north}/chat/search?q=${encodeURIComponent(q)}`, { cookie: owner })).json());
  expect((await search("Zucchini")).items).toEqual([]);
  const captioned = await created(await post({ body: "Plenty of marrows", threadId: planning.id }));
  expect((await search("marrows")).items).toMatchObject([{ id: captioned.id, thread: { available: true, id: planning.id } }]);
});

it("treats a topic from another community exactly like a missing one", async () => {
  const northTopic = await topic(north);
  const missing = await post({ threadId: randomUUID() }, member, "community", south);
  const foreign = await post({ threadId: northTopic.id }, member, "community", south);
  expect(foreign.status).toBe(404);
  expect(missing.status).toBe(404);
  expect(await foreign.json()).toEqual(await missing.json());
  expect(await (await post({ threadId: randomUUID() }, member, "community", south)).json()).toEqual({ code: "THREAD_NOT_FOUND" });
  expect(shares().filter(({ communityId }) => communityId === south)).toEqual([]);
  expect(app.db.select().from(chatMessage).where(eq(chatMessage.communityId, south)).all()).toEqual([]);
  expect(app.db.select().from(chatChange).where(eq(chatChange.communityId, south)).all()).toEqual([]);
});

it("allows a discussion only in Community Chat and only one attachment", async () => {
  const planning = await topic();
  const refused = await post({ threadId: planning.id }, owner, "announcements");
  expect(refused.status).toBe(400);
  expect(await refused.json()).toMatchObject({ code: "CHAT_THREAD_NOT_ALLOWED" });
  const memberAttempt = await post({ threadId: planning.id }, member, "announcements");
  const memberText = await post({ body: "text" }, member, "announcements");
  expect(memberAttempt.status).toBe(memberText.status);
  expect(await memberAttempt.json()).toEqual(await memberText.json());
  const both = await post({ meetupId: randomUUID(), threadId: planning.id });
  expect(both.status).toBe(400);
  expect(JSON.stringify(await both.json())).toContain("threadId");
});

it("refuses outsiders, revoked access, and unauthenticated requests without writing", async () => {
  const planning = await topic();
  const count = shares().length;
  expect((await post({ threadId: planning.id }, outsider)).status).toBe(404);
  expect((await app.request(base() + "/messages", { headers: { "idempotency-key": randomUUID() }, json: { threadId: planning.id } })).status).toBe(401);
  app.db.update(membership).set({ status: "suspended" }).where(eq(membership.id, memberNorth)).run();
  try {
    expect((await post({ threadId: planning.id })).status).toBe(404);
    expect(shares()).toHaveLength(count);
    expect((await created(await post({ body: "Still here" }, member, "community", south))).body).toBe("Still here");
  } finally {
    app.db.update(membership).set({ status: "active" }).where(eq(membership.id, memberNorth)).run();
  }
});

it("replays a retry without duplicating and conflicts on a changed attachment", async () => {
  const first = await topic(north, owner, "Retry one");
  const second = await topic(north, owner, "Retry two");
  const key = randomUUID();
  const count = shares().length;
  const original = await created(await post({ threadId: first.id }, member, "community", north, key));
  const replay = await created(await post({ threadId: first.id }, member, "community", north, key));
  expect(replay.id).toBe(original.id);
  expect(shares()).toHaveLength(count + 1);
  expect((await post({ threadId: second.id }, member, "community", north, key)).status).toBe(409);
  expect(shares()).toHaveLength(count + 1);
  const page = chatPageSchema.parse(await (await app.request(base() + `/messages?around=${original.id}`, { cookie: owner })).json());
  expect(page.items.find(({ id }) => id === original.id)?.thread).toMatchObject({ id: first.id });
});

it("drops the attachment when the message is removed", async () => {
  const planning = await topic(north, owner, "Removal");
  const key = randomUUID();
  const shared = await created(await post({ threadId: planning.id }, member, "community", north, key));
  const quote = await created(await post({ body: "Quoting", quoteMessageId: shared.id }, owner));
  const removed = await app.request(base() + `/messages/${shared.id}`, {
    cookie: member, method: "DELETE", json: { expectedVersion: 1, operationKey: randomUUID() },
  });
  expect(removed.status).toBe(200);
  expect(chatMessageSchema.parse(await removed.json())).toMatchObject({ removed: true, thread: null });
  expect(app.db.select().from(chatMessageThread).where(eq(chatMessageThread.messageId, shared.id)).all()).toEqual([]);
  const quoted = chatPageSchema.parse(await (await app.request(base() + "/messages", { cookie: owner })).json())
    .items.find(({ id }) => id === quote.id);
  expect(quoted?.quote).toMatchObject({ unavailable: true, body: null });
  expect(chatMessageSchema.parse(await (await post({ threadId: planning.id }, member, "community", north, key)).json()))
    .toMatchObject({ id: shared.id, removed: true, thread: null });
});

it("rejects at the database a share that crosses communities or leaves Community Chat", async () => {
  const southTopic = await topic(south, member, "South topic");
  const northShare = await created(await post({ body: "plain" }));
  expect(() => app.db.insert(chatMessageThread).values({
    communityId: north, feed: "community", messageId: northShare.id, threadId: southTopic.id,
  }).run()).toThrow();
  const announced = await created(await post({ body: "Announcement" }, owner, "announcements"));
  const northTopic = await topic(north, owner, "North topic");
  // drizzle wraps the driver's error; the constraint that fired is in its cause.
  let failure: unknown;
  try {
    app.db.run(sql`insert into chat_message_thread (community_id, feed, message_id, thread_id) values (${north}, 'announcements', ${announced.id}, ${northTopic.id})`);
  } catch (error) {
    failure = error instanceof Error ? error.cause : error;
  }
  expect(String(failure)).toMatch(/CHECK/);
});

it("projects an unavailable discussion without its identifier or title", async () => {
  const isolated = await openFeatureTestApp(chatWithSharers);
  try {
    const ownerAccount = isolated.register("gone-owner@example.test");
    const cookie = isolated.signIn("gone-owner@example.test");
    const community = isolated.createCommunity(ownerAccount, "Gone", "Owner");
    const made = threadSchema.parse(await (await isolated.request(`/api/communities/${community}/threads`, {
      cookie, headers: { "idempotency-key": randomUUID() }, json: { title: "Vanishing title", body: "Body" },
    })).json());
    const path = `/api/communities/${community}/chat/community/messages`;
    expect((await isolated.request(path, { cookie, headers: { "idempotency-key": randomUUID() }, json: { threadId: made.id } })).status).toBe(201);
    isolated.db.run(sql`PRAGMA foreign_keys = OFF`);
    isolated.db.delete(thread).where(eq(thread.id, made.id)).run();
    const raw = await (await isolated.request(path, { cookie })).text();
    expect(chatPageSchema.parse(JSON.parse(raw)).items[0]?.thread).toEqual({ available: false });
    expect(raw).not.toContain(made.id);
    expect(raw).not.toContain("Vanishing title");
  } finally {
    await isolated.close();
  }
});

const setSwitches = (communityId: string, switches: object) =>
  app.db.update(community).set({ featureSwitches: JSON.stringify(switches) }).where(eq(community.id, communityId)).run();

it("shows a shared discussion as unavailable while Discussions is off, and refuses new shares", async () => {
  const planning = await topic(north, owner, "Switched off");
  const shared = await created(await post({ threadId: planning.id }));
  const read = async () => chatPageSchema.parse(await (await app.request(base() + "/messages", { cookie: owner })).json()).items.find(({ id }) => id === shared.id)?.thread;
  setSwitches(north, { discussions: "off" });
  try {
    expect(await read()).toEqual({ available: false });
    const count = shares().length;
    const refused = await post({ threadId: planning.id });
    expect(refused.status).toBe(404);
    expect(await refused.json()).toEqual({ code: "COMMUNITY_NOT_FOUND" });
    expect(shares()).toHaveLength(count);
    expect(await (await post({ body: "Plain text" })).json()).toMatchObject({ body: "Plain text" });
  } finally {
    setSwitches(north, {});
  }
  expect(await read()).toEqual({ available: true, id: planning.id, title: "Switched off" });
});

it("scopes the switch to its own community", async () => {
  const southTopic = await topic(south, member, "South garden");
  const shared = await created(await post({ threadId: southTopic.id }, member, "community", south));
  setSwitches(north, { discussions: "off" });
  try {
    const page = chatPageSchema.parse(await (await app.request(base("community", south) + "/messages", { cookie: member })).json());
    expect(page.items.find(({ id }) => id === shared.id)?.thread).toEqual({ available: true, id: southTopic.id, title: "South garden" });
  } finally {
    setSwitches(north, {});
  }
});

it("refuses a share with 404 CHAT_SHARE_UNAVAILABLE when nothing implements the kind, and shows no thread", async () => {
  const quiet = await openFeatureTestApp((db, auth) => chatWithSharers(db, auth, quietChatShareables()));
  try {
    const ownerAccount = quiet.register("quiet-owner@example.test");
    const cookie = quiet.signIn("quiet-owner@example.test");
    const id = quiet.createCommunity(ownerAccount, "Quiet", "Owner");
    const made = threadSchema.parse(await (await quiet.request(`/api/communities/${id}/threads`, {
      cookie, headers: { "idempotency-key": randomUUID() }, json: { title: "Nobody shares", body: "Body" },
    })).json());
    const path = `/api/communities/${id}/chat/community/messages`;
    const refused = await quiet.request(path, { cookie, headers: { "idempotency-key": randomUUID() }, json: { threadId: made.id } });
    expect(refused.status).toBe(404);
    expect(await refused.json()).toEqual({ code: "CHAT_SHARE_UNAVAILABLE" });
    expect(quiet.db.select().from(chatMessage).where(eq(chatMessage.communityId, id)).all()).toEqual([]);
  } finally {
    await quiet.close();
  }
});
