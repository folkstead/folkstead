import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { chatPinsPageSchema, chatSearchPageSchema } from "#chat/contracts";
import { activityPageSchema } from "#contracts/activity-log";
import { chatChangesSchema, chatMessageSchema, chatPageSchema, chatReadPositionSchema, setChatReactionSchema } from "../../../../libs/contracts/src/chat.js";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { meetupWriteResultSchema } from "../../../../libs/contracts/src/meetup.js";
import { chatChange, chatFeedHead, chatMessage, chatReadPosition, session } from "../db/schema.js";
import { openTestApp } from "../testing/test-app.js";
import { membership, user } from "#platform/api/schema";
import type { TestApp } from "../testing/test-app.js";
import { mailedLink } from "#platform/api-testing";

let app: TestApp;
let owner: string;
let member: string;
let outsider: string;
let communityId: string;
let memberId: string;
let secondCommunityId: string;

beforeAll(async () => {
  app = await openTestApp();
  for (const email of ["chat-owner@example.test", "chat-member@example.test", "chat-outsider@example.test"]) await app.register(email);
  [owner, member, outsider] = await Promise.all([
    app.signIn("chat-owner@example.test"), app.signIn("chat-member@example.test"), app.signIn("chat-outsider@example.test"),
  ]);
  const response = await app.request("/api/communities", {
    cookie: owner,
    headers: { "idempotency-key": randomUUID() },
    json: {
      name: "Chat community",
      purpose: "Talk together",
      guidelines: "Be kind.",
      theme: "grove",
      displayName: "Owner",
    },
  });
  communityId = communitySchema.parse(await response.json()).id;
  const memberAccount = app.db.select().from(user).where(eq(user.email, "chat-member@example.test")).get();
  if (!memberAccount) throw new Error("Missing member fixture");
  memberId = randomUUID();
  app.db.insert(membership).values({
    id: memberId, communityId, accountId: memberAccount.id, displayName: "Member", role: "member", createdAt: new Date(),
  }).run();
  const second = await app.request("/api/communities", {
    cookie: outsider,
    headers: { "idempotency-key": randomUUID() },
    json: { name: "Other chat", purpose: "Other", guidelines: "Be kind.", theme: "clay", displayName: "Other owner" },
  });
  secondCommunityId = communitySchema.parse(await second.json()).id;
});

const base = (feed = "community", id = communityId) => `/api/communities/${id}/chat/${feed}`;

async function send(body: string, cookie = owner, feed = "community", quoteMessageId?: string, operationKey = randomUUID()) {
  const response = await app.request(base(feed) + "/messages", {
    cookie, headers: { "idempotency-key": operationKey }, json: { body, ...(quoteMessageId ? { quoteMessageId } : {}) },
  });
  return { response, operationKey };
}

async function message(response: Response) {
  expect(response.status).toBe(201);
  return chatMessageSchema.parse(await response.json());
}

afterAll(async () => app?.close());

it("serves the bounded community chat snapshot to an active member", async () => {
  const response = await app.request(`/api/communities/${communityId}/chat/community/messages`, { cookie: owner });
  expect(response.status).toBe(200);
  const snapshot = chatPageSchema.parse(await response.json());
  expect(snapshot).toMatchObject({
    items: [],
    hasOlder: false,
    hasNewer: false,
    changeCursor: 0,
    feedHead: 0,
    readSequence: 0,
    firstUnreadSequence: null,
    unreadCount: 0,
  });
  expect(snapshot.viewerMembershipId).toMatch(/^[0-9a-f-]{36}$/);
});

it("searches live text across feeds with stable scoped pages", async () => {
  const first = await message((await send("Needle first")).response);
  const second = await message((await send("needle announcement", owner, "announcements")).response);
  const third = await message((await send("A NEEDLE later", member)).response);
  const tiedAt = new Date("2026-01-01T00:00:00.000Z");
  for (const id of [first.id, second.id, third.id]) app.db.update(chatMessage).set({ createdAt: tiedAt }).where(eq(chatMessage.id, id)).run();
  const ordered = [first.id, second.id, third.id].sort().reverse();
  const path = `/api/communities/${communityId}/chat/search?q=needle`;
  const page = chatSearchPageSchema.parse(await (await app.request(path + "&limit=1", { cookie: member })).json());
  expect(page.items.map(({ id }) => id)).toEqual([ordered[0]]);
  expect(page.nextCursor).toEqual(expect.any(String));
  const next = chatSearchPageSchema.parse(await (await app.request(path + `&limit=1&cursor=${page.nextCursor}`, { cookie: member })).json());
  expect(next.items.map(({ id }) => id)).toEqual([ordered[1]]);
  const last = chatSearchPageSchema.parse(await (await app.request(path + `&limit=1&cursor=${next.nextCursor}`, { cookie: member })).json());
  expect(last.items.map(({ id }) => id)).toEqual([ordered[2]]);
  expect(last.nextCursor).toBeNull();
  expect(next.changeCursors.community).toBeGreaterThan(0);
  expect(next.changeCursors.announcements).toBeGreaterThan(0);
  expect((await app.request(`/api/communities/${communityId}/chat/search?q=other&cursor=${page.nextCursor}`, { cookie: member })).status).toBe(400);
  expect((await app.request(`/api/communities/${secondCommunityId}/chat/search?q=needle&cursor=${page.nextCursor}`, { cookie: outsider })).status).toBe(400);
  expect((await app.request(path, { cookie: outsider })).status).toBe(404);
  expect((await app.request(`/api/communities/${communityId}/chat/search?q=%20%20`, { cookie: member })).status).toBe(400);
  expect((await app.request(`/api/communities/${communityId}/chat/search?q=needle&cursor=bad`, { cookie: member })).status).toBe(400);
  expect((await app.request(path + "&limit=51", { cookie: member })).status).toBe(400);
  const literal = await message((await send("Literal %_ match")).response);
  const literalPage = chatSearchPageSchema.parse(await (await app.request(`/api/communities/${communityId}/chat/search?q=%25_`, { cookie: member })).json());
  expect(literalPage.items.map(({ id }) => id)).toEqual([literal.id]);
  const memberAccount = app.db.select().from(user).where(eq(user.email, "chat-member@example.test")).get();
  if (!memberAccount) throw new Error("Missing member account");
  app.db.insert(membership).values({ id: randomUUID(), communityId: secondCommunityId, accountId: memberAccount.id,
    displayName: "Second profile", role: "member", createdAt: new Date() }).run();
  const other = await app.request(base("community", secondCommunityId) + "/messages", {
    cookie: outsider, headers: { "idempotency-key": randomUUID() }, json: { body: "Needle in second community" },
  });
  const otherMessage = await message(other);
  const otherPage = chatSearchPageSchema.parse(await (await app.request(`/api/communities/${secondCommunityId}/chat/search?q=needle`, { cookie: member })).json());
  expect(otherPage.items.map(({ id }) => id)).toEqual([otherMessage.id]);
  expect((await app.request(base() + `/messages/${first.id}`, { cookie: owner, method: "PATCH", json: { body: "No match", expectedVersion: 1, operationKey: randomUUID() } })).status).toBe(200);
  expect((await app.request(base("announcements") + `/messages/${second.id}`, { cookie: owner, method: "DELETE", json: { expectedVersion: 1, operationKey: randomUUID() } })).status).toBe(200);
  const current = chatSearchPageSchema.parse(await (await app.request(path, { cookie: member })).json());
  expect(current.items.map(({ id }) => id)).toEqual([third.id]);
  app.db.update(membership).set({ status: "suspended" }).where(eq(membership.id, memberId)).run();
  try { expect((await app.request(path, { cookie: member })).status).toBe(404); }
  finally { app.db.update(membership).set({ status: "active" }).where(eq(membership.id, memberId)).run(); }
});

it("keeps owner pins independent from edits and unread, with replay and removal cleanup", async () => {
  const first = await message((await send("Pinned one")).response);
  const second = await message((await send("Pinned two")).response);
  const path = base() + `/messages/${first.id}/pin`;
  const before = chatPageSchema.parse(await (await app.request(base() + "/messages", { cookie: member })).json());
  const key = randomUUID();
  const pin = (pinned: boolean, operationKey = randomUUID(), cookie = owner) => app.request(path, { cookie, method: "PUT", json: { pinned, operationKey } });
  expect((await pin(true, randomUUID(), member)).status).toBe(404);
  const made = await pin(true, key);
  expect(made.status).toBe(200);
  expect(chatMessageSchema.parse(await made.json())).toMatchObject({ pinned: true, pinRevision: 1, version: 1, edited: false });
  const pinChanges = chatChangesSchema.parse(await (await app.request(base() + `/changes?after=${before.changeCursor}`, { cookie: member })).json());
  expect(pinChanges.changes.map(({ kind }) => kind)).toEqual(["pin-updated"]);
  expect((await pin(false, key)).status).toBe(409);
  expect(chatMessageSchema.parse(await (await pin(true, key)).json())).toMatchObject({ pinned: true, pinRevision: 1 });
  expect((await app.request(base("announcements") + `/messages/${first.id}/pin`, { cookie: owner, method: "PUT", json: { pinned: true, operationKey: randomUUID() } })).status).toBe(404);
  const other = await app.request(base() + `/messages/${second.id}/pin`, { cookie: owner, method: "PUT", json: { pinned: true, operationKey: randomUUID() } });
  expect(other.status).toBe(200);
  const tiedAt = new Date("2026-01-01T00:00:00.000Z");
  for (const id of [first.id, second.id]) app.db.update(chatMessage).set({ pinnedAt: tiedAt }).where(eq(chatMessage.id, id)).run();
  const ordered = [first.id, second.id].sort().reverse();
  const pins = chatPinsPageSchema.parse(await (await app.request(base() + "/pins?limit=1", { cookie: member })).json());
  expect(pins.items.map(({ id }) => id)).toEqual([ordered[0]]);
  const more = chatPinsPageSchema.parse(await (await app.request(base() + `/pins?limit=1&cursor=${pins.nextCursor}`, { cookie: member })).json());
  expect(more.items.map(({ id }) => id)).toEqual([ordered[1]]);
  expect((await app.request(base("announcements") + `/pins?cursor=${pins.nextCursor}`, { cookie: member })).status).toBe(400);
  expect((await app.request(base("community", secondCommunityId) + `/messages/${first.id}/pin`, { cookie: outsider, method: "PUT", json: { pinned: true, operationKey: randomUUID() } })).status).toBe(404);
  const after = chatPageSchema.parse(await (await app.request(base() + "/messages", { cookie: member })).json());
  expect(after).toMatchObject({ feedHead: before.feedHead, readSequence: before.readSequence, unreadCount: before.unreadCount });
  expect(after.changeCursor).toBe(before.changeCursor + 2);
  const ownerMembership = app.db.select().from(membership).where(and(eq(membership.communityId, communityId), eq(membership.role, "owner"))).get();
  if (!ownerMembership) throw new Error("Missing owner membership");
  app.db.update(membership).set({ role: "member" }).where(eq(membership.id, ownerMembership.id)).run();
  try { expect((await pin(true, key)).status).toBe(404); }
  finally { app.db.update(membership).set({ role: "owner" }).where(eq(membership.id, ownerMembership.id)).run(); }
  expect((await pin(false)).status).toBe(200);
  expect(chatMessageSchema.parse(await (await pin(true, key)).json())).toMatchObject({ pinned: false, pinRevision: 2 });
  expect((await pin(true)).status).toBe(200);
  const edited = await app.request(base() + `/messages/${first.id}`, { cookie: owner, method: "PATCH", json: { body: "Edited pin", expectedVersion: 1, operationKey: randomUUID() } });
  expect(edited.status).toBe(200);
  expect(chatMessageSchema.parse(await edited.json())).toMatchObject({ version: 2, pinned: true, pinRevision: 3 });
  expect((await app.request(base() + `/messages/${first.id}`, { cookie: owner, method: "DELETE", json: { expectedVersion: 2, operationKey: randomUUID() } })).status).toBe(200);
  expect(chatPinsPageSchema.parse(await (await app.request(base() + "/pins", { cookie: member })).json()).items.map(({ id }) => id)).toEqual([second.id]);
  expect(chatMessageSchema.parse(await (await pin(true, key)).json())).toMatchObject({ removed: true, pinned: false, version: 3 });
  app.db.update(membership).set({ status: "suspended" }).where(eq(membership.id, memberId)).run();
  try { expect((await app.request(base() + "/pins", { cookie: member })).status).toBe(404); }
  finally { app.db.update(membership).set({ status: "active" }).where(eq(membership.id, memberId)).run(); }
});

it("shares only a scoped Meetup and catches up its current card through removal", async () => {
  const schedule = {
    title: "Coffee meetup", description: "Details stay on the Meetup page",
    localStart: "2040-01-15T15:00", planningZone: "America/New_York", utcOffsetMinutes: -300,
    durationMinutes: 60, mode: "in-person", location: "Community room",
  };
  const meetups = (id: string) => `/api/communities/${id}/meetups`;
  const write = (path: string, cookie: string, json: object, method = "POST", key = randomUUID()) =>
    app.request(path, { cookie, method, headers: { "idempotency-key": key }, json });
  const meetup = meetupWriteResultSchema.parse(await (await write(meetups(communityId), owner, schedule)).json());
  const other = meetupWriteResultSchema.parse(await (await write(meetups(secondCommunityId), outsider, schedule)).json());
  expect((await write(base() + "/messages", member, { body: "Foreign", meetupId: other.id })).status).toBe(404);
  expect((await write(base("announcements") + "/messages", owner, { body: "Attached", meetupId: meetup.id })).status).toBe(400);
  const operationKey = randomUUID();
  const share = () => write(base() + "/messages", member, { meetupId: meetup.id }, "POST", operationKey);
  const shared = await message(await share());
  expect(shared).toMatchObject({ body: null, meetup: { id: meetup.id, title: schedule.title, version: 1 } });
  expect((await message(await share())).id).toBe(shared.id);
  expect((await write(base() + "/messages", member, { meetupId: other.id }, "POST", operationKey)).status).toBe(409);
  const reply = await message((await send("See you", owner, "community", shared.id)).response);
  expect(reply.quote?.body).toBe("Shared a Meetup");
  const snapshot = async () => chatPageSchema.parse(await (await app.request(base() + `/messages?around=${shared.id}`, { cookie: owner })).json());
  const before = await snapshot();
  expect((await write(meetups(communityId) + "/" + meetup.id, owner, { ...schedule, title: "Late coffee", expectedVersion: 1 }, "PATCH")).status).toBe(200);
  expect((await write(meetups(communityId) + "/" + meetup.id + "/cancel", owner, { expectedVersion: 2 })).status).toBe(200);
  const catchup = async () => chatChangesSchema.parse(await (await app.request(base() + `/changes?after=${before.changeCursor}`, { cookie: owner })).json());
  const changes = await catchup();
  expect(changes.changes).toHaveLength(2);
  expect(changes.changes[0]?.message).toMatchObject({ id: shared.id, sequence: shared.sequence, version: 1, edited: false,
    meetup: { title: "Late coffee", status: "cancelled", version: 3 } });
  expect(changes.changes[0]?.message.meetup).not.toHaveProperty("location");
  expect(await snapshot()).toMatchObject({ feedHead: before.feedHead, unreadCount: before.unreadCount, readSequence: before.readSequence });
  expect((await app.request(base() + `/messages/${shared.id}`, { cookie: member, method: "DELETE",
    json: { operationKey: randomUUID(), expectedVersion: 1 } })).status).toBe(200);
  expect((await message(await share())).meetup).toBeNull();
  expect((await catchup()).changes.every(({ message: item }) => item.removed && item.meetup === null && item.reactions.length === 0)).toBe(true);
});

it("replays a desired reaction without undoing a later change, including for announcement readers", async () => {
  const announced = await message((await send("An update", owner, "announcements")).response);
  const path = base("announcements");
  const react = (active: boolean, operationKey = randomUUID(), cookie = member) =>
    app.request(path + `/messages/${announced.id}/reactions`, { cookie, method: "PUT", json: { emoji: "like", active, operationKey } });
  const snapshot = async (cookie: string) => chatPageSchema.parse(await (await app.request(path + `/messages?around=${announced.id}`, { cookie })).json());
  const before = await snapshot(member);
  const firstKey = randomUUID();
  const first = await react(true, firstKey);
  expect(first.status).toBe(200);
  expect(chatMessageSchema.parse(await first.json())).toMatchObject({ version: 1, edited: false, reactionRevision: 1,
    reactions: [{ emoji: "like", count: 1, isOwn: true }] });
  expect((await snapshot(owner)).items.find(({ id }) => id === announced.id)?.reactions).toEqual([{ emoji: "like", count: 1, isOwn: false }]);
  expect((await react(true)).status).toBe(200);
  expect((await react(false, firstKey)).status).toBe(409);
  expect((await react(false)).status).toBe(200);
  const replay = await react(true, firstKey);
  expect(chatMessageSchema.parse(await replay.json())).toMatchObject({ version: 1, reactionRevision: 2, reactions: [] });
  expect(await snapshot(member)).toMatchObject({ feedHead: before.feedHead, changeCursor: before.changeCursor + 2, readSequence: before.readSequence, unreadCount: before.unreadCount });
  expect((await react(true, randomUUID(), outsider)).status).toBe(404);
  const invalidFeed = await app.request(base() + `/messages/${announced.id}/reactions`, {
    cookie: member, method: "PUT", json: { emoji: "like", active: true, operationKey: randomUUID() },
  });
  expect(invalidFeed.status).toBe(404);
  app.db.update(membership).set({ status: "suspended" }).where(eq(membership.id, memberId)).run();
  try {
    expect((await react(true, firstKey)).status).toBe(404);
  } finally {
    app.db.update(membership).set({ status: "active" }).where(eq(membership.id, memberId)).run();
  }
  const latestKey = randomUUID();
  expect((await react(true, latestKey)).status).toBe(200);
  expect((await app.request(path + `/messages/${announced.id}`, { cookie: owner, method: "DELETE",
    json: { expectedVersion: 1, operationKey: randomUUID() } })).status).toBe(200);
  expect(chatMessageSchema.parse(await (await react(true, latestKey)).json())).toMatchObject({ removed: true, reactions: [] });
  expect((await react(true)).status).toBe(404);
});

it("accepts exactly the six reactions and counts each new kind once per member", async () => {
  const kinds = ["like", "love", "laugh", "celebrate", "surprised", "folded-hands"];
  for (const emoji of kinds) expect(setChatReactionSchema.safeParse({ emoji, active: true, operationKey: randomUUID() }).success).toBe(true);
  for (const emoji of ["wow", "👍", "folded_hands", ""]) expect(setChatReactionSchema.safeParse({ emoji, active: true, operationKey: randomUUID() }).success).toBe(false);
  const target = await message((await send("React to me")).response);
  const react = (emoji: string, active: boolean, cookie: string, id = communityId) =>
    app.request(base("community", id) + `/messages/${target.id}/reactions`, { cookie, method: "PUT", json: { emoji, active, operationKey: randomUUID() } });
  for (const emoji of ["laugh", "surprised", "folded-hands"]) {
    expect(chatMessageSchema.parse(await (await react(emoji, true, member)).json()).reactions).toContainEqual({ emoji, count: 1, isOwn: true });
    expect(chatMessageSchema.parse(await (await react(emoji, true, owner)).json()).reactions).toContainEqual({ emoji, count: 2, isOwn: true });
    expect((await react(emoji, true, outsider)).status).toBe(404);
    expect((await react(emoji, true, outsider, secondCommunityId)).status).toBe(404);
  }
  const both = chatMessageSchema.parse(await (await react("like", true, member)).json()).reactions;
  expect(both.map(({ emoji }) => emoji).sort()).toEqual(["folded-hands", "laugh", "like", "surprised"]);
  for (const emoji of ["laugh", "surprised", "folded-hands"]) {
    expect(chatMessageSchema.parse(await (await react(emoji, false, member)).json()).reactions).toContainEqual({ emoji, count: 1, isOwn: false });
    expect(chatMessageSchema.parse(await (await react(emoji, false, owner)).json()).reactions.some((item) => item.emoji === emoji)).toBe(false);
  }
  expect((await react("wow", true, member)).status).toBe(400);
});

it("enforces feed and community permissions and safely replays sends after a lost response", async () => {
  const operationKey = randomUUID();
  const created = await message((await send("Hello chat", member, "community", undefined, operationKey)).response);
  const replay = await message((await send("Hello chat", member, "community", undefined, operationKey)).response);
  expect(replay.id).toBe(created.id);
  expect((await send("Changed retry", member, "community", undefined, operationKey)).response.status).toBe(409);
  expect((await send("Member announcement", member, "announcements")).response.status).toBe(404);
  expect((await send("Owner announcement", owner, "announcements")).response.status).toBe(201);
  expect((await app.request(base() + "/messages", { cookie: outsider })).status).toBe(404);
  expect((await app.request(base("community", secondCommunityId) + `/messages`, {
    cookie: outsider, headers: { "idempotency-key": randomUUID() }, json: { body: "Foreign quote", quoteMessageId: created.id },
  })).status).toBe(404);
});

it("reads the newest page on request, whatever is unread, and changes no read position", async () => {
  const path = base("announcements");
  for (let index = 1; index <= 6; index++) await message((await send(`Notice ${index}`, owner, "announcements")).response);
  const read = async (query: string) => chatPageSchema.parse(await (await app.request(path + "/messages" + query, { cookie: member })).json());
  const usual = await read("?limit=3");
  expect(usual.firstUnreadSequence).not.toBeNull();
  expect(usual.hasNewer).toBe(true);
  const newest = await read("?newest=true&limit=3");
  expect(newest.items.map(({ body }) => body)).toEqual(["Notice 4", "Notice 5", "Notice 6"]);
  expect(newest).toMatchObject({ hasOlder: true, hasNewer: false, readSequence: usual.readSequence, firstUnreadSequence: usual.firstUnreadSequence, unreadCount: usual.unreadCount });
  expect((await read("?limit=3")).readSequence).toBe(usual.readSequence);
  for (const query of ["?newest=true&afterSequence=1", "?newest=true&beforeSequence=9", `?newest=true&around=${randomUUID()}`, "?newest=1"]) {
    expect((await app.request(path + "/messages" + query, { cookie: member })).status).toBe(400);
  }
  expect((await app.request(path + "/messages?newest=true", { cookie: outsider })).status).toBe(404);
});

it("quotes a formatted message as plain text and cuts after flattening", async () => {
  const formatted = await message((await send("**Bold** and _soft_ with [a link](https://example.com/secret) and ![pic](https://example.com/p.png)", member)).response);
  const reply = await message((await send("Replying", owner, "community", formatted.id)).response);
  expect(reply.quote?.body).toBe("Bold and soft with a link and pic");
  const long = await message((await send("**" + "bold ".repeat(99) + "bold**", member)).response);
  const longReply = await message((await send("Replying", owner, "community", long.id)).response);
  expect(longReply.quote?.body).toHaveLength(280);
  expect(longReply.quote?.body).not.toContain("*");
  const imageOnly = await message((await send("![](https://example.com/p.png)", member)).response);
  const imageReply = await message((await send("Replying", owner, "community", imageOnly.id)).response);
  expect(imageReply.quote?.body).toBe("![](https://example.com/p.png)");
});

it("uses versioned edits and removals while keeping quotes bounded and current", async () => {
  const source = await message((await send("A".repeat(400), member)).response);
  const reply = await message((await send("Quoted reply", owner, "community", source.id)).response);
  expect(reply.quote?.body).toHaveLength(280);
  const editKey = randomUUID();
  const editBody = { body: "Edited source", expectedVersion: 1, operationKey: editKey };
  const editedResponse = await app.request(base() + `/messages/${source.id}`, { cookie: member, method: "PATCH", json: editBody });
  expect(editedResponse.status).toBe(200);
  expect(chatMessageSchema.parse(await editedResponse.json())).toMatchObject({ id: source.id, body: "Edited source", version: 2, edited: true });
  const editReplay = await app.request(base() + `/messages/${source.id}`, { cookie: member, method: "PATCH", json: editBody });
  expect(chatMessageSchema.parse(await editReplay.json())).toMatchObject({ id: source.id, version: 2 });
  expect((await app.request(base() + `/messages/${source.id}`, {
    cookie: member, method: "PATCH", json: { body: "Stale", expectedVersion: 1, operationKey: randomUUID() },
  })).status).toBe(409);
  const around = chatPageSchema.parse(await (await app.request(base() + `/messages?around=${reply.id}`, { cookie: owner })).json());
  expect(around.items.find(({ id }) => id === reply.id)?.quote).toMatchObject({ body: "Edited source", version: 2, edited: true });
  expect((await app.request(base() + `/messages/${source.id}`, {
    cookie: owner, method: "DELETE", json: { expectedVersion: 2, operationKey: randomUUID() },
  })).status).toBe(400);
  const removeKey = randomUUID();
  const removedResponse = await app.request(base() + `/messages/${source.id}`, {
    cookie: owner, method: "DELETE", json: { expectedVersion: 2, operationKey: removeKey, reason: "Community guideline" },
  });
  expect(removedResponse.status).toBe(200);
  expect(chatMessageSchema.parse(await removedResponse.json())).toMatchObject({ body: null, version: 3, removed: true });
  const replayRemoval = await app.request(base() + `/messages/${source.id}`, {
    cookie: owner, method: "DELETE", json: { expectedVersion: 2, operationKey: removeKey, reason: "Community guideline" },
  });
  expect(replayRemoval.status).toBe(200);
  const audit = await app.request(`/api/communities/${communityId}/admin/activity/search`, { cookie: owner, json: {} });
  expect(audit.status).toBe(200);
  const actions = activityPageSchema.parse(await audit.json());
  expect(actions.items.filter(({ kind, reason }) => kind === "message-removed" && reason === "Community guideline")).toHaveLength(1);
  const after = chatPageSchema.parse(await (await app.request(base() + `/messages?around=${reply.id}`, { cookie: owner })).json());
  expect(after.items.find(({ id }) => id === reply.id)?.quote).toMatchObject({ body: null, version: 3, unavailable: true });
  const removedReply = await app.request(base() + `/messages/${reply.id}`, {
    cookie: owner, method: "DELETE", json: { expectedVersion: 1, operationKey: randomUUID() },
  });
  expect(removedReply.status).toBe(200);
  expect(chatMessageSchema.parse(await removedReply.json())).toMatchObject({ id: reply.id, body: null, removed: true, quote: null });
});

it("pages stable history around a direct target with both older and newer boundaries", async () => {
  const seeded = [];
  for (let index = 0; index < 12; index++) seeded.push(await message((await send(`Page ${index}`)).response));
  const older = chatPageSchema.parse(await (await app.request(base() + `/messages?beforeSequence=${seeded[8]?.sequence}&limit=3`, { cookie: owner })).json());
  expect(older.items).toHaveLength(3);
  expect(older.items.map(({ sequence }) => sequence)).toEqual([...older.items.map(({ sequence }) => sequence)].sort((a, b) => a - b));
  expect(older.hasNewer).toBe(true);
  const target = seeded[5];
  if (!target) throw new Error("Missing page target");
  const around = chatPageSchema.parse(await (await app.request(base() + `/messages?around=${target.id}&limit=5`, { cookie: owner })).json());
  expect(around.items.some(({ id }) => id === target.id)).toBe(true);
  expect(around.hasOlder).toBe(true);
  expect(around.hasNewer).toBe(true);
  expect((await app.request(base() + `/messages?around=${randomUUID()}`, { cookie: owner })).status).toBe(404);
});

it("catches up through a captured high-water mark and detects pruned or invalid cursors", async () => {
  const first = await message((await send("Catch one")).response);
  const second = await message((await send("Catch two")).response);
  const page = chatChangesSchema.parse(await (await app.request(base() + "/changes?after=0&limit=1", { cookie: owner })).json());
  expect(page.changes).toHaveLength(1);
  const later = await message((await send("After capture")).response);
  const rest = chatChangesSchema.parse(await (await app.request(
    base() + `/changes?after=${page.nextCursor}&through=${page.capturedCursor}&limit=100`, { cookie: owner },
  )).json());
  expect(rest.changes.some(({ message: item }) => item.id === later.id)).toBe(false);
  expect(rest.hasMore).toBe(false);
  expect((await app.request(base() + `/changes?after=${page.capturedCursor + 100}`, { cookie: owner })).status).toBe(400);
  const changes = app.db.select().from(chatChange).where(and(
    eq(chatChange.communityId, communityId), eq(chatChange.feed, "community"),
  )).all();
  const earliest = changes.reduce((value, row) => Math.min(value, row.cursor), Number.POSITIVE_INFINITY);
  app.db.delete(chatChange).where(and(
    eq(chatChange.communityId, communityId), eq(chatChange.feed, "community"), eq(chatChange.cursor, earliest),
  )).run();
  const stale = chatChangesSchema.parse(await (await app.request(base() + "/changes?after=0", { cookie: owner })).json());
  expect(stale.resetRequired).toBe(true);
  expect(stale.changes).toEqual([]);
  expect([first.id, second.id]).not.toContain(later.id);
});

it("advances private reads monotonically and atomically anchors the first unread snapshot", async () => {
  const before = chatPageSchema.parse(await (await app.request(base() + "/messages", { cookie: member })).json());
  expect((await app.request(base() + "/read", { cookie: member, method: "PUT", json: { sequence: before.feedHead } })).status).toBe(200);
  const own = await message((await send("Member own", member)).response);
  const fromOwner = await message((await send("Unread for member", owner)).response);
  const snapshot = chatPageSchema.parse(await (await app.request(base() + "/messages", { cookie: member })).json());
  expect(snapshot.firstUnreadSequence).toBe(fromOwner.sequence);
  expect(snapshot.unreadCount).toBeGreaterThanOrEqual(1);
  expect(snapshot.items.some(({ id }) => id === fromOwner.id)).toBe(true);
  const advanced = await app.request(base() + "/read", { cookie: member, method: "PUT", json: { sequence: fromOwner.sequence } });
  expect(chatReadPositionSchema.parse(await advanced.json()).sequence).toBe(fromOwner.sequence);
  const regressed = await app.request(base() + "/read", { cookie: member, method: "PUT", json: { sequence: own.sequence } });
  expect(chatReadPositionSchema.parse(await regressed.json()).sequence).toBe(fromOwner.sequence);
  expect((await app.request(base() + "/read", { cookie: member, method: "PUT", json: { sequence: fromOwner.sequence + 10_000 } })).status).toBe(400);
});

it("initializes an invited member at both feed tails while keeping retained history browseable", async () => {
  const email = "chat-newcomer@example.test";
  await app.register(email);
  const newcomer = await app.signIn(email);
  const communityTail = chatPageSchema.parse(await (await app.request(base() + "/messages", { cookie: owner })).json()).feedHead;
  const announcementTail = chatPageSchema.parse(await (await app.request(base("announcements") + "/messages", { cookie: owner })).json()).feedHead;
  const issued = await app.request(`/api/communities/${communityId}/invitations`, { cookie: owner, json: { email } });
  expect(issued.status).toBe(201);
  const invitationMail = app.inbox.messages.findLast((item) => item.to === email);
  if (!invitationMail) throw new Error("Missing newcomer invitation mail");
  const token = mailedLink(invitationMail.text).pathname.split("/").at(-1);
  if (!token) throw new Error("Missing invitation token");
  const accepted = await app.request(`/api/invitations/${token}/accept`, {
    cookie: newcomer, json: { displayName: "Newcomer", guidelinesAccepted: true, guidelines: "Be kind." },
  });
  expect(accepted.status).toBe(201);
  const account = app.db.select().from(user).where(eq(user.email, email)).get();
  if (!account) throw new Error("Missing newcomer account");
  const joined = app.db.select().from(membership).where(and(
    eq(membership.communityId, communityId), eq(membership.accountId, account.id),
  )).get();
  if (!joined) throw new Error("Missing newcomer membership");
  const positions = app.db.select().from(chatReadPosition).where(and(
    eq(chatReadPosition.communityId, communityId), eq(chatReadPosition.memberId, joined.id),
  )).all();
  expect(positions).toEqual(expect.arrayContaining([
    expect.objectContaining({ feed: "community", sequence: communityTail }),
    expect.objectContaining({ feed: "announcements", sequence: announcementTail }),
  ]));
  const history = chatPageSchema.parse(await (await app.request(base() + `/messages?beforeSequence=${communityTail + 1}&limit=5`, { cookie: newcomer })).json());
  expect(history.items.length).toBeGreaterThan(0);
  expect(history.readSequence).toBe(communityTail);
});

// A blocked demo request waits until the blocker goes away, which an open SSE stream never does here. Reseeding
// can take over a second on a slow runner, so this generous limit only turns a real deadlock into a clear failure.
const deadlockMilliseconds = 15_000;

async function unblocked<T>(pending: Promise<T>, failure: string) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      pending,
      new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error(failure)), deadlockMilliseconds); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

it("does not let an open demo SSE stream block ordinary requests or reset chat data", async () => {
  const demo = await openTestApp({ demo: true });
  try {
    await demo.register("stream-owner@example.test");
    const cookie = await demo.signIn("stream-owner@example.test");
    const created = await demo.request("/api/communities", {
      cookie, headers: { "idempotency-key": randomUUID() },
      json: { name: "Stream demo", purpose: "Stream", guidelines: "Kind", theme: "ink", displayName: "Streamer" },
    });
    const id = communitySchema.parse(await created.json()).id;
    expect((await demo.request(`/api/communities/${id}/chat/community/messages`, {
      cookie, headers: { "idempotency-key": randomUUID() }, json: { body: "Reset me" },
    })).status).toBe(201);
    const eventsPath = `/api/communities/${id}/chat/commun%69ty/events/`;
    const head = await unblocked(
      demo.request(`/api/communities/${id}/chat/community/events`, { cookie, method: "HEAD" }), "HEAD opened an SSE stream",
    );
    expect(head.status).toBe(204);
    expect((await unblocked(demo.request("/api/health"), "HEAD blocked demo admission")).status).toBe(200);
    const stream = await demo.request(eventsPath, { cookie });
    expect(stream.status).toBe(200);
    const reader = stream.body?.getReader();
    if (!reader) throw new Error("Expected an SSE body");
    let streamOpen = true;
    const drained = (async () => {
      try {
        while (!(await reader.read()).done);
      } catch {
        // Cancelling the reader below also ends the stream.
      }
      streamOpen = false;
    })();
    expect((await unblocked(demo.request("/api/health"), "SSE blocked demo admission")).status).toBe(200);
    const reset = await unblocked(demo.request("/api/dev/demo/reset", { method: "POST", json: {} }), "SSE blocked demo reset");
    expect(reset.status).toBe(200);
    // The reset finished without waiting for the stream to end: it is still open until the test cancels it.
    expect(streamOpen).toBe(true);
    await reader.cancel();
    await drained;
  } finally {
    await demo.close();
  }
}, 4 * deadlockMilliseconds);

it("revalidates session expiry and membership revocation on an idle heartbeat", async () => {
  const heartbeatApp = await openTestApp();
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  try {
    const ownerEmail = "heartbeat-owner@example.test";
    const expiredEmail = "heartbeat-expired@example.test";
    const revokedEmail = "heartbeat-revoked@example.test";
    for (const email of [ownerEmail, expiredEmail, revokedEmail]) await heartbeatApp.register(email);
    const [heartbeatOwner, expiredCookie, revokedCookie] = await Promise.all([
      heartbeatApp.signIn(ownerEmail), heartbeatApp.signIn(expiredEmail), heartbeatApp.signIn(revokedEmail),
    ]);
    const created = await heartbeatApp.request("/api/communities", {
      cookie: heartbeatOwner, headers: { "idempotency-key": randomUUID() },
      json: { name: "Heartbeat chat", purpose: "Reconnect safely", guidelines: "Be kind.", theme: "grove", displayName: "Owner" },
    });
    const heartbeatCommunityId = communitySchema.parse(await created.json()).id;
    const accounts = heartbeatApp.db.select().from(user).all();
    const expiredAccount = accounts.find(({ email }) => email === expiredEmail);
    const revokedAccount = accounts.find(({ email }) => email === revokedEmail);
    if (!expiredAccount || !revokedAccount) throw new Error("Missing heartbeat account fixture");
    const expiredMembershipId = randomUUID();
    const revokedMembershipId = randomUUID();
    heartbeatApp.db.insert(membership).values([
      { id: expiredMembershipId, communityId: heartbeatCommunityId, accountId: expiredAccount.id, displayName: "Expires", role: "member", createdAt: new Date() },
      { id: revokedMembershipId, communityId: heartbeatCommunityId, accountId: revokedAccount.id, displayName: "Revoked", role: "member", createdAt: new Date() },
    ]).run();
    const messagesPath = `/api/communities/${heartbeatCommunityId}/chat/community/messages`;
    expect((await heartbeatApp.request(messagesPath, {
      cookie: heartbeatOwner, headers: { "idempotency-key": randomUUID() }, json: { body: "Initial head" },
    })).status).toBe(201);
    const eventsPath = `/api/communities/${heartbeatCommunityId}/chat/community/events`;
    const [expiredStream, revokedStream] = await Promise.all([
      heartbeatApp.request(eventsPath, { cookie: expiredCookie }), heartbeatApp.request(eventsPath, { cookie: revokedCookie }),
    ]);
    const expiredReader = expiredStream.body?.getReader();
    const revokedReader = revokedStream.body?.getReader();
    if (!expiredReader || !revokedReader) throw new Error("Expected heartbeat SSE bodies");
    expect(new TextDecoder().decode((await expiredReader.read()).value)).toContain("event: wakeup");
    expect(new TextDecoder().decode((await revokedReader.read()).value)).toContain("event: wakeup");

    const head = heartbeatApp.db.select().from(chatFeedHead).where(and(
      eq(chatFeedHead.communityId, heartbeatCommunityId), eq(chatFeedHead.feed, "community"),
    )).get();
    if (!head) throw new Error("Missing heartbeat feed head");
    heartbeatApp.db.update(chatFeedHead).set({ changeHead: head.changeHead + 1 }).where(and(
      eq(chatFeedHead.communityId, heartbeatCommunityId), eq(chatFeedHead.feed, "community"),
    )).run();
    const durableExpired = expiredReader.read();
    const durableRevoked = revokedReader.read();
    await vi.advanceTimersByTimeAsync(15_000);
    const durableChunks = await Promise.all([durableExpired, durableRevoked]);
    expect(new TextDecoder().decode(durableChunks[0].value)).toContain(`"head":${head.changeHead + 1}`);

    heartbeatApp.db.update(session).set({ expiresAt: new Date(0) }).where(eq(session.userId, expiredAccount.id)).run();
    heartbeatApp.db.update(membership).set({ status: "revoked" }).where(eq(membership.id, revokedMembershipId)).run();
    const expiredClosed = expiredReader.read();
    const revokedClosed = revokedReader.read();
    await vi.advanceTimersByTimeAsync(15_000);
    expect((await expiredClosed).done).toBe(true);
    expect((await revokedClosed).done).toBe(true);
  } finally {
    try {
      await heartbeatApp.close();
    } finally {
      vi.useRealTimers();
    }
  }
});

it("revalidates the original session before delivering an SSE wakeup", async () => {
  const stream = await app.request(base() + "/events", { cookie: member });
  expect(stream.status).toBe(200);
  const reader = stream.body?.getReader();
  if (!reader) throw new Error("Expected SSE response body");
  const initial = await reader.read();
  expect(new TextDecoder().decode(initial.value)).toContain("event: wakeup");
  expect((await app.request("/api/auth/sign-out", { cookie: member, method: "POST", json: {} })).status).toBe(200);
  expect((await send("Wake after logout", owner)).response.status).toBe(201);
  const closed = await Promise.race([
    reader.read(),
    new Promise<never>((_resolve, reject) => setTimeout(() => reject(new Error("SSE stayed open after logout")), 2_000)),
  ]);
  expect(closed.done).toBe(true);
});
