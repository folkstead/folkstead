import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  chatChangesSchema, chatMessageSchema, chatPageSchema, chatPinsPageSchema, chatSearchPageSchema,
} from "../../../../libs/contracts/src/chat.js";
import type { ChatMessage } from "../../../../libs/contracts/src/chat.js";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { replyPageSchema, replySchema, threadDetailSchema, threadPageSchema, threadSchema } from "../../../../libs/contracts/src/conversation.js";
import { everyoneMentionError, mentionSuggestionsSchema } from "../../../../libs/contracts/src/mention.js";
import { chatMessageMention, replyMention, threadMention } from "../db/schema.js";
import { openTestApp } from "../testing/test-app.js";
import { membership, user } from "#platform/api/schema";
import type { TestApp } from "../testing/test-app.js";

let app: TestApp;
let owner: string;
let communityId: string;
let ownerMemberId: string;
let otherCommunityId: string;
let accounts = 0;

interface Person { cookie: string; id: string }

async function join(displayName: string, options: { status?: "active" | "suspended" | "revoked"; community?: string } = {}): Promise<Person> {
  const email = `mention-${accounts++}@example.test`;
  await app.register(email);
  const cookie = await app.signIn(email);
  const account = app.db.select().from(user).where(eq(user.email, email)).get();
  if (!account) throw new Error("Missing account");
  const id = randomUUID();
  app.db.insert(membership).values({
    id, communityId: options.community ?? communityId, accountId: account.id, displayName, role: "member", status: options.status ?? "active", createdAt: new Date(),
  }).run();
  return { cookie, id };
}

async function createCommunity(cookie: string, name: string, displayName: string) {
  const response = await app.request("/api/communities", {
    cookie, headers: { "idempotency-key": randomUUID() },
    json: { name, purpose: "Talk together", guidelines: "Be kind.", theme: "grove", displayName },
  });
  expect(response.status).toBe(201);
  return communitySchema.parse(await response.json()).id;
}

let ana: Person;
let anaLopez: Person;
let bo: Person;
let bystander: Person;

beforeAll(async () => {
  app = await openTestApp();
  await app.register("mention-owner@example.test");
  owner = await app.signIn("mention-owner@example.test");
  communityId = await createCommunity(owner, "Mention community", "Owner");
  const ownerRow = app.db.select().from(membership).where(and(eq(membership.communityId, communityId), eq(membership.role, "owner"))).get();
  if (!ownerRow) throw new Error("Missing owner membership");
  ownerMemberId = ownerRow.id;
  ana = await join("Ana");
  anaLopez = await join("Ana Lopez");
  bo = await join("Bo");
  bystander = await join("Bystander");
  await app.register("mention-other@example.test");
  const other = await app.signIn("mention-other@example.test");
  otherCommunityId = await createCommunity(other, "Other mention community", "Outsider Ollie");
});
afterAll(async () => app?.close());

const base = (feed = "community") => `/api/communities/${communityId}/chat/${feed}`;
const threadsPath = () => `/api/communities/${communityId}/threads`;

async function send(body: string, cookie = owner, feed = "community") {
  return app.request(base(feed) + "/messages", { cookie, headers: { "idempotency-key": randomUUID() }, json: { body } });
}

async function post(body: string, cookie = owner, feed = "community") {
  const response = await send(body, cookie, feed);
  expect(response.status).toBe(201);
  return chatMessageSchema.parse(await response.json());
}

async function edit(target: ChatMessage, body: string, cookie = owner) {
  const response = await app.request(base(target.feed) + `/messages/${target.id}`, {
    cookie, method: "PATCH", json: { body, expectedVersion: target.version, operationKey: randomUUID() },
  });
  expect(response.status).toBe(200);
  return chatMessageSchema.parse(await response.json());
}

async function read(target: ChatMessage, cookie: string) {
  const response = await app.request(base(target.feed) + `/messages?around=${target.id}&limit=5`, { cookie });
  expect(response.status).toBe(200);
  const found = chatPageSchema.parse(await response.json()).items.find(({ id }) => id === target.id);
  if (!found) throw new Error("Message not listed");
  return found;
}

function spans(message: { body: string | null; mentions: ChatMessage["mentions"] }) {
  return message.mentions.map(({ start, end, memberId, displayName }) => ({ text: message.body?.slice(start, end), memberId, displayName }));
}

function suggestions(communityIdValue: string, query: string, cookie: string) {
  return app.request(`/api/communities/${communityIdValue}/mention-suggestions${query}`, { cookie });
}

describe("mention suggestions", () => {
  it("lists active members of this community only, never the viewer, starts-with first", async () => {
    const response = await suggestions(communityId, "?q=ana", ana.cookie);
    expect(response.status).toBe(200);
    expect(mentionSuggestionsSchema.parse(await response.json()).items).toEqual([
      { id: anaLopez.id, displayName: "Ana Lopez" },
    ]);
    const forOwner = mentionSuggestionsSchema.parse(await (await suggestions(communityId, "?q=ana", owner)).json()).items;
    expect(forOwner.map(({ displayName }) => displayName)).toEqual(["Ana", "Ana Lopez"]);
  });

  it("ranks names that start with the query before names that contain it, then alphabetically", async () => {
    const inside = await join("Mia Rowan");
    const start = await join("Rowan Reed");
    const early = await join("Aaron Rowan");
    const items = mentionSuggestionsSchema.parse(await (await suggestions(communityId, "?q=%20ROWAN%20", owner)).json()).items;
    expect(items.map(({ displayName }) => displayName)).toEqual(["Rowan Reed", "Aaron Rowan", "Mia Rowan"]);
    expect(items.map(({ id }) => id)).toEqual([start.id, early.id, inside.id]);
  });

  it("leaves out suspended and former members and members of other communities", async () => {
    await join("Quill Suspended", { status: "suspended" });
    await join("Quill Revoked", { status: "revoked" });
    await join("Quill Elsewhere", { community: otherCommunityId });
    const live = await join("Quill Active");
    const items = mentionSuggestionsSchema.parse(await (await suggestions(communityId, "?q=quill", owner)).json()).items;
    expect(items).toEqual([{ id: live.id, displayName: "Quill Active" }]);
  });

  it("caps the list at eight and lists alphabetically when the query is empty", { timeout: 30_000 }, async () => {
    const crowded = await createCommunity(owner, "Crowded", "Owner of crowd");
    for (const letter of "ABCDEFGHIJ") await join(`${letter} Crowd`, { community: crowded });
    const items = mentionSuggestionsSchema.parse(await (await suggestions(crowded, "", owner)).json()).items;
    expect(items.map(({ displayName }) => displayName)).toEqual(["A Crowd", "B Crowd", "C Crowd", "D Crowd", "E Crowd", "F Crowd", "G Crowd", "H Crowd"]);
    const same = mentionSuggestionsSchema.parse(await (await suggestions(crowded, "?q=crowd", owner)).json()).items;
    expect(same).toHaveLength(8);
  });

  it("requires membership of the community and a short query", async () => {
    const outsider = await join("Visitor", { community: otherCommunityId });
    expect((await suggestions(communityId, "?q=an", outsider.cookie)).status).toBe(404);
    const revoked = await join("Gone Member", { status: "revoked" });
    expect((await suggestions(communityId, "?q=an", revoked.cookie)).status).toBe(404);
    expect((await app.request(`/api/communities/${communityId}/mention-suggestions?q=an`)).status).toBe(401);
    expect((await suggestions(communityId, `?q=${"x".repeat(61)}`, owner)).status).toBe(400);
    expect((await suggestions(communityId, `?q=${"x".repeat(60)}`, owner)).status).toBe(200);
    expect((await suggestions(communityId, "?q=a&q=b", owner)).status).toBe(400);
  });
});

describe("saving and reading mentions in Chat", () => {
  it("saves the longest name at a word boundary and returns current names", async () => {
    const message = await post("Hi @Ana Lopez, and @Ana, and @Bo! cc @bystander");
    expect(spans(message)).toEqual([
      { text: "@Ana Lopez", memberId: anaLopez.id, displayName: "Ana Lopez" },
      { text: "@Ana", memberId: ana.id, displayName: "Ana" },
      { text: "@Bo", memberId: bo.id, displayName: "Bo" },
      { text: "@bystander", memberId: bystander.id, displayName: "Bystander" },
    ]);
    expect(message.mentionsYou).toBe(false);
    expect(chatMessageSchema.parse(await read(message, ana.cookie)).mentions).toEqual(message.mentions);
  });

  it("does not mention inside a word, an email address, or a longer name", async () => {
    const message = await post("mail bo@Bo.test, hello@Ana, @Anabel, @Bob and @Bo_x");
    expect(message.mentions).toEqual([]);
  });

  it("saves nothing for code, a link, or an escape that shifts offsets", async () => {
    const message = await post("`@Ana` and\n\n```\n@Bo\n```\n\n[@Bystander](https://example.com) https://example.com/@Ana \\* @Bo");
    expect(message.mentions).toEqual([]);
    expect(app.db.select().from(chatMessageMention).where(eq(chatMessageMention.messageId, message.id)).all()).toEqual([]);
  });

  it("does not resolve members of another community, suspended or former members, or ambiguous names", async () => {
    await join("Twin");
    await join("twin  ");
    await join("Sleepy Sam", { status: "suspended" });
    await join("Former Fran", { status: "revoked" });
    const message = await post("@Outsider Ollie @Sleepy Sam @Former Fran @Twin");
    expect(message.mentions).toEqual([]);
  });

  it("prefers the longest name even when a shorter one is a different member", async () => {
    const message = await post("@Ana Lopez");
    expect(spans(message)).toEqual([{ text: "@Ana Lopez", memberId: anaLopez.id, displayName: "Ana Lopez" }]);
  });

  it("flags mentionsYou for the mentioned member and everyone, never for the author", async () => {
    const message = await post("@Bo please read");
    expect((await read(message, bo.cookie)).mentionsYou).toBe(true);
    expect((await read(message, ana.cookie)).mentionsYou).toBe(false);
    expect((await read(message, owner)).mentionsYou).toBe(false);
    const self = await post("note to self @Bo", bo.cookie);
    expect(self.mentionsYou).toBe(false);
    expect((await read(self, ana.cookie)).mentionsYou).toBe(false);
  });

  it("drops the mention of a member who is later suspended or removed, and brings it back when they return", async () => {
    const leaving = await join("Leaving Lee");
    const staying = await join("Staying Sue");
    const message = await post("@Leaving Lee and @Staying Sue");
    expect(message.mentions).toHaveLength(2);
    app.db.update(membership).set({ status: "suspended" }).where(eq(membership.id, leaving.id)).run();
    expect(spans(await read(message, owner))).toEqual([{ text: "@Staying Sue", memberId: staying.id, displayName: "Staying Sue" }]);
    app.db.update(membership).set({ status: "revoked" }).where(eq(membership.id, leaving.id)).run();
    expect((await read(message, owner)).mentions).toHaveLength(1);
    app.db.update(membership).set({ status: "active" }).where(eq(membership.id, leaving.id)).run();
    expect((await read(message, owner)).mentions).toHaveLength(2);
  });

  it("shows a renamed member's current name, and an edit that keeps the old text keeps the mention", async () => {
    const renamed = await join("Old Name");
    const message = await post("Hello @Old Name, welcome");
    app.db.update(membership).set({ displayName: "New Name" }).where(eq(membership.id, renamed.id)).run();
    const now = await read(message, owner);
    expect(spans(now)).toEqual([{ text: "@Old Name", memberId: renamed.id, displayName: "New Name" }]);
    const edited = await edit(now, "Hello @Old Name, welcome aboard");
    expect(spans(edited)).toEqual([{ text: "@Old Name", memberId: renamed.id, displayName: "New Name" }]);
    const again = await edit(edited, "Hello again @New Name and @Old Name");
    expect(spans(again)).toEqual([
      { text: "@New Name", memberId: renamed.id, displayName: "New Name" },
      { text: "@Old Name", memberId: renamed.id, displayName: "New Name" },
    ]);
  });

  it("does not keep an old name for a member who is no longer active", async () => {
    const renamed = await join("Fading Fay");
    const message = await post("Hello @Fading Fay");
    app.db.update(membership).set({ displayName: "Faded Fay", status: "suspended" }).where(eq(membership.id, renamed.id)).run();
    const edited = await edit(message, "Hello @Fading Fay again");
    expect(edited.mentions).toEqual([]);
  });

  it("replaces the saved mentions on edit and clears them when the text no longer mentions anyone", async () => {
    const message = await post("@Ana and @Bo");
    const edited = await edit(message, "just @Bo now");
    expect(spans(edited)).toEqual([{ text: "@Bo", memberId: bo.id, displayName: "Bo" }]);
    expect(app.db.select().from(chatMessageMention).where(eq(chatMessageMention.messageId, message.id)).all()).toHaveLength(1);
    const cleared = await edit(edited, "nobody");
    expect(cleared.mentions).toEqual([]);
    expect(cleared.mentionsYou).toBe(false);
    expect(app.db.select().from(chatMessageMention).where(eq(chatMessageMention.messageId, message.id)).all()).toEqual([]);
  });

  it("repeats a create with the same key and returns the same mentions", async () => {
    const key = randomUUID();
    const send = () => app.request(base() + "/messages", { cookie: owner, headers: { "idempotency-key": key }, json: { body: "once @Bo" } });
    const first = chatMessageSchema.parse(await (await send()).json());
    const second = chatMessageSchema.parse(await (await send()).json());
    expect(second.mentions).toEqual(first.mentions);
    expect(app.db.select().from(chatMessageMention).where(eq(chatMessageMention.messageId, first.id)).all()).toHaveLength(1);
  });

  it("removes the mentions with the message", async () => {
    const message = await post("bye @Bo");
    const removed = await app.request(base() + `/messages/${message.id}`, {
      cookie: owner, method: "DELETE", json: { expectedVersion: 1, operationKey: randomUUID() },
    });
    expect(removed.status).toBe(200);
    const body = chatMessageSchema.parse(await removed.json());
    expect(body).toMatchObject({ removed: true, mentions: [], mentionsYou: false });
    expect(app.db.select().from(chatMessageMention).where(eq(chatMessageMention.messageId, message.id)).all()).toEqual([]);
    expect(await read(body, bo.cookie)).toMatchObject({ mentions: [], mentionsYou: false });
  });

  it("carries mentions in search, pins, and the change feed", async () => {
    const before = chatPageSchema.parse(await (await app.request(base() + "/messages", { cookie: owner })).json()).changeCursor;
    const message = await post("zebra crossing with @Bo");
    const pinned = await app.request(base() + `/messages/${message.id}/pin`, { cookie: owner, method: "PUT", json: { pinned: true, operationKey: randomUUID() } });
    expect(pinned.status).toBe(200);
    const search = chatSearchPageSchema.parse(await (await app.request(`/api/communities/${communityId}/chat/search?q=zebra%20crossing`, { cookie: bo.cookie })).json());
    expect(search.items.map(({ id, mentionsYou }) => ({ id, mentionsYou }))).toEqual([{ id: message.id, mentionsYou: true }]);
    expect(spans(search.items[0] ?? message)).toEqual([{ text: "@Bo", memberId: bo.id, displayName: "Bo" }]);
    const pins = chatPinsPageSchema.parse(await (await app.request(base() + "/pins", { cookie: bo.cookie })).json());
    expect(pins.items.find(({ id }) => id === message.id)).toMatchObject({ mentionsYou: true, mentions: [{ memberId: bo.id }] });
    const changes = chatChangesSchema.parse(await (await app.request(base() + `/changes?after=${before}`, { cookie: ana.cookie })).json());
    const created = changes.changes.find((change) => change.message.id === message.id);
    expect(created?.message).toMatchObject({ mentionsYou: false, mentions: [{ memberId: bo.id }] });
  });

  it("serves no mentions on notices", async () => {
    const page = chatPageSchema.parse(await (await app.request(base() + "/messages?limit=50", { cookie: owner })).json());
    for (const item of page.items.filter(({ notice }) => notice)) expect(item).toMatchObject({ mentions: [], mentionsYou: false });
  });
});

describe("@everyone", () => {
  it("is accepted from the owner in Community Chat and Announcements", async () => {
    for (const feed of ["community", "announcements"] as const) {
      const message = await post("Heads up @Everyone: tonight", owner, feed);
      expect(spans(message)).toEqual([{ text: "@Everyone", memberId: null, displayName: "everyone" }]);
      expect(message.mentionsYou).toBe(false);
      const seen = await read(message, bo.cookie);
      expect(seen.mentionsYou).toBe(true);
      expect(spans(seen)).toEqual([{ text: "@Everyone", memberId: null, displayName: "everyone" }]);
      expect(app.db.select().from(chatMessageMention).where(and(eq(chatMessageMention.messageId, message.id), eq(chatMessageMention.feed, feed))).get())
        .toMatchObject({ memberId: null });
    }
  });

  it("is rejected from a member with the inline error and saves nothing", async () => {
    const response = await send("hey @everyone", bo.cookie);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "INVALID_INPUT", fieldErrors: { body: [everyoneMentionError] } });
    expect(everyoneMentionError).toBe("Only the owner can mention everyone.");
    const page = chatPageSchema.parse(await (await app.request(base() + "/messages?limit=50", { cookie: owner })).json());
    expect(page.items.some((item) => item.body === "hey @everyone")).toBe(false);
  });

  it("is rejected when an edit adds it, and the message keeps its text", async () => {
    const message = await post("plain", bo.cookie);
    const response = await app.request(base() + `/messages/${message.id}`, {
      cookie: bo.cookie, method: "PATCH", json: { body: "plain @EVERYONE", expectedVersion: 1, operationKey: randomUUID() },
    });
    expect(response.status).toBe(400);
    expect((await read(message, owner)).body).toBe("plain");
  });

  it("is allowed again when the owner edits their message", async () => {
    const message = await post("first");
    const edited = await edit(message, "now @everyone");
    expect(edited.mentions).toMatchObject([{ memberId: null }]);
  });

  it("is plain text in code, as part of a longer word, or when another name is longer", async () => {
    const message = await post("`@everyone` @everyones foo@everyone");
    expect(message.mentions).toEqual([]);
    const named = await join("Everyone Else");
    expect(spans(await post("@Everyone Else"))).toEqual([{ text: "@Everyone Else", memberId: named.id, displayName: "Everyone Else" }]);
  });

  it("is rejected in a Discussion, even from the owner, in the opening message and in a reply", async () => {
    const topic = await app.request(threadsPath(), { cookie: owner, headers: { "idempotency-key": randomUUID() }, json: { title: "Topic", body: "hello @everyone" } });
    expect(topic.status).toBe(400);
    expect(await topic.json()).toMatchObject({ code: "INVALID_INPUT", fieldErrors: { body: [everyoneMentionError] } });
    const created = await app.request(threadsPath(), { cookie: owner, headers: { "idempotency-key": randomUUID() }, json: { title: "Topic", body: "hello" } });
    const { id } = threadSchema.parse(await created.json());
    const answer = await app.request(`${threadsPath()}/${id}/replies`, { cookie: owner, headers: { "idempotency-key": randomUUID() }, json: { body: "yo @everyone" } });
    expect(answer.status).toBe(400);
    const replies = replyPageSchema.parse(await (await app.request(`${threadsPath()}/${id}/replies`, { cookie: owner })).json());
    expect(replies.items).toEqual([]);
  });

});

describe("mentions in Discussions", () => {
  it("saves and reads mentions in the opening message, its replies, and the outcome", async () => {
    const created = await app.request(threadsPath(), {
      cookie: owner, headers: { "idempotency-key": randomUUID() }, json: { title: "Planning", body: "Thoughts, @Bo and @Ana Lopez? Not @Nobody." },
    });
    expect(created.status).toBe(201);
    const topic = threadSchema.parse(await created.json());
    expect(spans(topic)).toEqual([
      { text: "@Bo", memberId: bo.id, displayName: "Bo" },
      { text: "@Ana Lopez", memberId: anaLopez.id, displayName: "Ana Lopez" },
    ]);
    expect(topic.mentionsYou).toBe(false);

    const asBo = threadDetailSchema.parse(await (await app.request(`${threadsPath()}/${topic.id}`, { cookie: bo.cookie })).json());
    expect(asBo).toMatchObject({ mentionsYou: true });
    expect(spans(asBo)).toEqual(spans(topic));
    expect(threadDetailSchema.parse(await (await app.request(`${threadsPath()}/${topic.id}`, { cookie: bystander.cookie })).json()).mentionsYou).toBe(false);

    const answered = await app.request(`${threadsPath()}/${topic.id}/replies`, {
      cookie: bo.cookie, headers: { "idempotency-key": randomUUID() }, json: { body: "Sure @Bystander, and thanks @Owner" },
    });
    expect(answered.status).toBe(201);
    const answer = replySchema.parse(await answered.json());
    expect(spans(answer)).toEqual([
      { text: "@Bystander", memberId: bystander.id, displayName: "Bystander" },
      { text: "@Owner", memberId: ownerMemberId, displayName: "Owner" },
    ]);
    expect(answer.mentionsYou).toBe(false);

    const replies = (cookie: string) => app.request(`${threadsPath()}/${topic.id}/replies`, { cookie }).then(async (response) => replyPageSchema.parse(await response.json()));
    expect((await replies(bystander.cookie)).items[0]).toMatchObject({ id: answer.id, mentionsYou: true });
    expect((await replies(owner)).items[0]).toMatchObject({ id: answer.id, mentionsYou: true });
    expect((await replies(bo.cookie)).items[0]).toMatchObject({ id: answer.id, mentionsYou: false });
    expect((await replies(ana.cookie)).items[0]).toMatchObject({ id: answer.id, mentionsYou: false });

    const outcome = await app.request(`${threadsPath()}/${topic.id}/outcome`, { cookie: owner, method: "PUT", json: { replyId: answer.id } });
    expect(outcome.status).toBe(200);
    const detail = threadDetailSchema.parse(await outcome.json());
    expect(detail.outcome).toMatchObject({ id: answer.id, mentionsYou: true });
    expect(spans(detail.outcome ?? answer)).toEqual(spans(answer));
    const seenByBystander = threadDetailSchema.parse(await (await app.request(`${threadsPath()}/${topic.id}`, { cookie: bystander.cookie })).json());
    expect(seenByBystander.outcome).toMatchObject({ mentionsYou: true });

    const list = threadPageSchema.parse(await (await app.request(threadsPath(), { cookie: bo.cookie })).json());
    expect(list.items.find(({ id }) => id === topic.id)).toMatchObject({ mentionsYou: true, mentions: [{ memberId: bo.id }, { memberId: anaLopez.id }] });
    expect(app.db.select().from(threadMention).where(eq(threadMention.threadId, topic.id)).all()).toHaveLength(2);
    expect(app.db.select().from(replyMention).where(eq(replyMention.replyId, answer.id)).all()).toHaveLength(2);
  });

  it("leaves out a mention of a member who is no longer active and shows a renamed member's current name", async () => {
    const leaving = await join("Departing Dee");
    const renamed = await join("Before Bea");
    const created = await app.request(threadsPath(), {
      cookie: owner, headers: { "idempotency-key": randomUUID() }, json: { title: "Names", body: "@Departing Dee @Before Bea" },
    });
    const topic = threadSchema.parse(await created.json());
    app.db.update(membership).set({ status: "suspended" }).where(eq(membership.id, leaving.id)).run();
    app.db.update(membership).set({ displayName: "After Bea" }).where(eq(membership.id, renamed.id)).run();
    const detail = threadDetailSchema.parse(await (await app.request(`${threadsPath()}/${topic.id}`, { cookie: owner })).json());
    expect(spans(detail)).toEqual([{ text: "@Before Bea", memberId: renamed.id, displayName: "After Bea" }]);
  });

  it("does not resolve people outside the community in a Discussion", async () => {
    const created = await app.request(threadsPath(), {
      cookie: owner, headers: { "idempotency-key": randomUUID() }, json: { title: "Outside", body: "@Outsider Ollie" },
    });
    expect(threadSchema.parse(await created.json()).mentions).toEqual([]);
  });

  it("repeats a Discussion create with the same key and keeps one set of mentions", async () => {
    const key = randomUUID();
    const send = () => app.request(threadsPath(), { cookie: owner, headers: { "idempotency-key": key }, json: { title: "Twice", body: "@Bo" } });
    const first = threadSchema.parse(await (await send()).json());
    const second = threadSchema.parse(await (await send()).json());
    expect(second.mentions).toEqual(first.mentions);
    expect(app.db.select().from(threadMention).where(eq(threadMention.threadId, first.id)).all()).toHaveLength(1);
  });
});
