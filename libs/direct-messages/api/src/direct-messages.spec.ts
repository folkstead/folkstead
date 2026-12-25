import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { z } from "zod";
import { chatReadPositionSchema } from "#contracts/chat";
import {
  directChangesSchema, directConversationDailyLimit, directConversationListSchema, directConversationSchema, directMessagePageSchema, directMessageSchema,
  directUnreadSummarySchema,
} from "#direct-messages/contracts";
import type { DirectConversation, DirectMessage } from "#direct-messages/contracts";
import { quietMessagePhotos } from "#messaging/api";
import { openFeatureTestApp } from "#platform/api-testing";
import { membership, user } from "#platform/api/schema";
import { DirectMessagesModule } from "./direct-messages.module.js";
import { directConversation } from "./schema.js";

// These specs run without Chat, so the photo store is the do-nothing default: no upload exists and no photo is ever found.
// Photos in this feature are tested with Chat's real store in apps/api/src/chat/photos-everywhere.spec.ts.

// Access through suspension, the owner's setting, shared feeds, sign-out, live events, and reports run on the whole
// app in apps/api/src/direct-messages and apps/api/src/chat.
const directNames = ["owner", "alice", "bob", "carol", "dave", "staff", "other"] as const;
type DirectName = typeof directNames[number];

// One community with an owner and four members, and a second community where Alice and Bob also belong under
// other profiles. "staff" is an account with no membership; "other" owns the second community.
async function openDirectFixture(prefix: string) {
  const app = await openFeatureTestApp((db, auth) => [DirectMessagesModule.register(db, auth, quietMessagePhotos())]);
  const email = (name: DirectName) => `${prefix}-${name}@example.test`;
  const accounts: Record<DirectName, string> = { owner: "", alice: "", bob: "", carol: "", dave: "", staff: "", other: "" };
  const cookies: Record<DirectName, string> = { owner: "", alice: "", bob: "", carol: "", dave: "", staff: "", other: "" };
  for (const name of directNames) {
    accounts[name] = app.register(email(name));
    cookies[name] = app.signIn(email(name));
  }
  const communityId = app.createCommunity(accounts.owner, "Direct community");
  const otherCommunityId = app.createCommunity(accounts.other, "Other direct community");
  for (const [name, displayName] of [["alice", "Alice"], ["bob", "Bob"], ["carol", "Carol"], ["dave", "Dave"]] as const) app.join(communityId, accounts[name], displayName);
  app.join(otherCommunityId, accounts.alice, "Alice elsewhere");
  app.join(otherCommunityId, accounts.bob, "Bob elsewhere");

  function member(name: DirectName, id = communityId) {
    const row = app.db.select().from(membership).where(and(eq(membership.communityId, id), eq(membership.accountId, accounts[name]))).get();
    if (!row) throw new Error("Missing membership for " + name);
    return row;
  }

  const base = (id = communityId) => `/api/communities/${id}/direct-messages`;

  function open(name: DirectName, memberId: string, id = communityId, key: string = randomUUID()) {
    return app.request(base(id), { cookie: cookies[name], headers: { "idempotency-key": key }, json: { memberId } });
  }

  async function conversation(response: Response, status = 200): Promise<DirectConversation> {
    expect(response.status).toBe(status);
    return directConversationSchema.parse(await response.json());
  }

  // Opens (or creates) the conversation between two members of the community and returns its ID.
  async function between(from: DirectName, to: DirectName, id = communityId) {
    return (await conversation(await open(from, member(to, id).id, id))).id;
  }

  function send(name: DirectName, conversationId: string, body: string, extra: object = {}, key: string = randomUUID(), id = communityId) {
    return app.request(base(id) + `/${conversationId}/messages`, { cookie: cookies[name], headers: { "idempotency-key": key }, json: { body, ...extra } });
  }

  async function message(response: Response, status = 201): Promise<DirectMessage> {
    expect(response.status).toBe(status);
    return directMessageSchema.parse(await response.json());
  }

  async function code(response: Response) {
    return z.looseObject({ code: z.string().optional() }).parse(await response.json()).code;
  }

  async function header(name: DirectName, conversationId: string, id = communityId) {
    return conversation(await app.request(base(id) + `/${conversationId}`, { cookie: cookies[name] }));
  }

  const setStatus = (name: DirectName, status: "active" | "suspended" | "revoked", id = communityId) => {
    app.db.update(membership).set({ status }).where(eq(membership.id, member(name, id).id)).run();
  };

  return {
    app, cookies, communityId, otherCommunityId, email, member, base, open, conversation, between, send, message, code, header, setStatus,
    close: () => app.close(),
  };
}

let f: Awaited<ReturnType<typeof openDirectFixture>>;

beforeAll(async () => { f = await openDirectFixture("dm"); });
afterAll(async () => f?.close());

const path = (conversationId: string, suffix = "") => f.base() + `/${conversationId}${suffix}`;
const get = (name: DirectName, url: string) => f.app.request(url, { cookie: f.cookies[name] });
const write = (name: DirectName, url: string, method: string, json: object) => f.app.request(url, { cookie: f.cookies[name], method, json });
const page = async (name: DirectName, conversationId: string, query = "") => {
  const response = await get(name, path(conversationId, "/messages" + query));
  expect(response.status).toBe(200);
  return directMessagePageSchema.parse(await response.json());
};
const list = async (name: DirectName, query = "") => {
  const response = await get(name, f.base() + query);
  expect(response.status).toBe(200);
  return directConversationListSchema.parse(await response.json());
};

it("opens one conversation per pair whoever starts it, and replays a retried open", async () => {
  const key = randomUUID();
  const started = await f.conversation(await f.open("alice", f.member("bob").id, f.communityId, key));
  expect(started).toMatchObject({
    otherMember: { membershipId: f.member("bob").id, displayName: "Bob" }, unreadCount: 0, muted: false, blockedByMe: false, canSend: true, sendBlockedReason: null,
  });
  const reverse = await f.conversation(await f.open("bob", f.member("alice").id));
  expect(reverse.id).toBe(started.id);
  expect(reverse.otherMember).toEqual({ membershipId: f.member("alice").id, displayName: "Alice", photoVersion: null });
  expect((await f.conversation(await f.open("alice", f.member("bob").id, f.communityId, key))).id).toBe(started.id);
  const changed = await f.open("alice", f.member("carol").id, f.communityId, key);
  expect(changed.status).toBe(409);
  expect(await f.code(changed)).toBe("CREATE_OPERATION_CONFLICT");
  const rows = f.app.db.select().from(directConversation).where(eq(directConversation.communityId, f.communityId)).all();
  expect(rows.filter((row) => [row.lowMemberId, row.highMemberId].sort().join() === [f.member("alice").id, f.member("bob").id].sort().join())).toHaveLength(1);
  expect((await f.app.request(f.base(), { cookie: f.cookies.alice, json: { memberId: f.member("bob").id } })).status).toBe(400);
  expect((await f.open("alice", "not-a-uuid")).status).toBe(400);
});

it("rejects messaging yourself and treats an inactive member like one that does not exist", async () => {
  const self = await f.open("alice", f.member("alice").id);
  expect(self.status).toBe(400);
  expect(await f.code(self)).toBe("DIRECT_CONVERSATION_SELF");
  const missing = await f.open("alice", randomUUID());
  const missingBody: unknown = await missing.json();
  expect(missing.status).toBe(404);
  expect(missingBody).toEqual({ code: "MEMBER_NOT_FOUND" });
  f.setStatus("dave", "suspended");
  try {
    const suspended = await f.open("alice", f.member("dave").id);
    expect([suspended.status, await suspended.json()]).toEqual([404, missingBody]);
  } finally { f.setStatus("dave", "active"); }
  const elsewhere = await f.open("alice", f.member("other", f.otherCommunityId).id);
  expect([elsewhere.status, await elsewhere.json()]).toEqual([404, missingBody]);
  const outsider = await f.open("staff", f.member("bob").id);
  expect(outsider.status).toBe(404);
  expect(await f.code(outsider)).toBe("COMMUNITY_NOT_FOUND");
});

it("limits new conversations per member per rolling day without counting reopened ones", async () => {
  const now = new Date();
  const extra = Array.from({ length: directConversationDailyLimit + 1 }, (_, index) => ({ index, userId: randomUUID(), memberId: randomUUID() }));
  for (const { index, userId, memberId } of extra) {
    f.app.db.insert(user).values({ id: userId, name: "Extra", email: `dm-extra-${index}@example.test`, emailVerified: true, createdAt: now, updatedAt: now }).run();
    f.app.db.insert(membership).values({ id: memberId, communityId: f.communityId, accountId: userId, displayName: `Extra ${index}`, role: "member", createdAt: now }).run();
  }
  // Conversations others start with Dave do not count toward Dave's limit.
  await f.between("carol", "dave");
  const opened: string[] = [];
  for (const { memberId } of extra.slice(0, directConversationDailyLimit)) opened.push((await f.conversation(await f.open("dave", memberId))).id);
  const last = extra.at(-1);
  if (!last) throw new Error("Missing extra member");
  const limited = await f.open("dave", last.memberId);
  expect(limited.status).toBe(429);
  expect(await f.code(limited)).toBe("DIRECT_CONVERSATION_RATE_LIMITED");
  expect((await f.conversation(await f.open("dave", extra[0]?.memberId ?? ""))).id).toBe(opened[0]);
  expect((await f.conversation(await f.open("dave", f.member("carol").id))).otherMember.displayName).toBe("Carol");
  // A day later, the oldest one no longer counts.
  const firstId = opened[0];
  if (!firstId) throw new Error("Missing first conversation");
  f.app.db.update(directConversation).set({ createdAt: new Date(now.getTime() - 86_400_001) }).where(eq(directConversation.id, firstId)).run();
  expect((await f.open("dave", last.memberId)).status).toBe(200);
  for (const { memberId } of extra) f.app.db.update(membership).set({ status: "revoked" }).where(eq(membership.id, memberId)).run();
});

it("lists conversations by latest activity with a stable cursor, unread counts, and matching headers", async () => {
  const withBob = await f.between("carol", "bob");
  const withAlice = await f.between("carol", "alice");
  const empty = await f.between("alice", "dave");
  await f.message(await f.send("bob", withBob, "Hi Carol"));
  await f.message(await f.send("alice", withAlice, "Hello Carol"));
  await f.message(await f.send("alice", withAlice, "Still there?"));
  const all = await list("carol");
  const relevant = all.items.filter((item) => [withBob, withAlice].includes(item.id));
  expect(relevant.map(({ id, unreadCount }) => [id, unreadCount])).toEqual([[withAlice, 2], [withBob, 1]]);
  const first = await list("carol", "?limit=1");
  expect(first.items).toHaveLength(1);
  expect(first.nextCursor).toEqual(expect.any(String));
  const ids = [first.items[0]?.id];
  let cursor = first.nextCursor;
  while (cursor) {
    const next = await list("carol", `?limit=1&cursor=${cursor}`);
    ids.push(next.items[0]?.id);
    cursor = next.nextCursor;
  }
  expect(ids).toEqual(all.items.map(({ id }) => id));
  expect((await get("carol", f.base() + "?cursor=bad")).status).toBe(400);
  expect((await get("carol", f.base() + "?limit=51")).status).toBe(400);
  expect((await get("alice", f.base() + `?cursor=${first.nextCursor ?? ""}`)).status).toBe(400);
  for (const item of relevant) expect(await f.header("carol", item.id)).toEqual(item);
  // A conversation nobody has written in appears only for the member who opened it.
  expect((await list("alice")).items.map(({ id }) => id)).toContain(empty);
  expect((await list("dave")).items.map(({ id }) => id)).not.toContain(empty);
  expect((await f.header("dave", empty)).otherMember.displayName).toBe("Alice");
});

it("shows each participant the last message's first line, and nobody else", async () => {
  const id = await f.between("alice", "dave");
  expect(await f.header("alice", id)).not.toHaveProperty("lastMessage");
  const lastFor = async (name: DirectName) => (await list(name)).items.find((item) => item.id === id)?.lastMessage;
  const sent = await f.message(await f.send("alice", id, "\n**Bring** the [drums](https://example.com/secret)\nand the sticks\n\nSecond paragraph"));
  expect(await lastFor("alice")).toEqual({ isOwn: true, kind: "text", text: "Bring the drums" });
  expect(await lastFor("dave")).toEqual({ isOwn: false, kind: "text", text: "Bring the drums" });
  expect((await f.header("dave", id)).lastMessage).toEqual({ isOwn: false, kind: "text", text: "Bring the drums" });
  for (const name of ["owner", "bob", "staff", "other"] as const) {
    expect((await get(name, path(id))).status).toBe(404);
    expect(await (await get(name, f.base())).text()).not.toContain("Bring the drums");
  }
  const edited = await write("alice", path(id, `/messages/${sent.id}`), "PATCH", { body: "Bring snacks", expectedVersion: 1, operationKey: randomUUID() });
  expect(edited.status).toBe(200);
  expect(await lastFor("dave")).toEqual({ isOwn: false, kind: "text", text: "Bring snacks" });

  // A block leaves the history, so both still read the same last line, and neither answer says there is a block.
  expect((await write("dave", path(id, "/block"), "PUT", {})).status).toBe(200);
  for (const name of ["alice", "dave"] as const) expect(await lastFor(name)).toEqual({ isOwn: name === "alice", kind: "text", text: "Bring snacks" });
  expect((await f.app.request(path(id, "/block"), { cookie: f.cookies.dave, method: "DELETE" })).status).toBe(200);

  const removed = await write("alice", path(id, `/messages/${sent.id}`), "DELETE", { expectedVersion: 2, operationKey: randomUUID() });
  expect(removed.status).toBe(200);
  for (const name of ["alice", "dave"] as const) {
    expect(await lastFor(name)).toEqual({ isOwn: name === "alice", kind: "removed" });
    expect(await (await get(name, f.base())).text()).not.toContain("Bring");
  }

  const poll = await f.message(await f.send("dave", id, "", { poll: { question: "Which hall?", options: ["North", "South"], showResultsWhileOpen: true } }));
  expect(poll.poll).toBeDefined();
  expect(await lastFor("alice")).toEqual({ isOwn: false, kind: "poll" });

  // A suspended member reads nothing, and the other keeps the last line.
  f.setStatus("dave", "suspended");
  try {
    expect((await get("dave", f.base())).status).toBe(404);
    expect(await lastFor("alice")).toEqual({ isOwn: false, kind: "poll" });
  } finally { f.setStatus("dave", "active"); }
});

it("quotes a formatted message as plain text", async () => {
  const id = await f.between("alice", "carol");
  const sent = await f.message(await f.send("alice", id, "**Bold** and [a link](https://example.com/secret) " + "word ".repeat(100)));
  const reply = await f.message(await f.send("carol", id, "Reply", { quoteMessageId: sent.id }));
  expect(reply.quote?.body).toHaveLength(280);
  expect(reply.quote?.body?.startsWith("Bold and a link word word")).toBe(true);
  expect(reply.quote?.body).not.toMatch(/[*\[\]()]/u);
});

it("sends, quotes, edits, removes, and reacts with versioned conflicts", async () => {
  const id = await f.between("alice", "carol");
  const other = await f.between("alice", "bob");
  const sent = await f.message(await f.send("alice", id, "  First words  "));
  expect(sent).toMatchObject({ conversationId: id, body: "First words", version: 1, isOwn: true, edited: false, removed: false, quote: null, reactions: [] });
  const elsewhere = await f.message(await f.send("alice", other, "Elsewhere"));
  const crossQuote = await f.send("carol", id, "Quote", { quoteMessageId: elsewhere.id });
  expect(crossQuote.status).toBe(404);
  expect(await f.code(crossQuote)).toBe("DIRECT_MESSAGE_NOT_FOUND");
  const reply = await f.message(await f.send("carol", id, "Reply", { quoteMessageId: sent.id }));
  expect(reply.quote).toEqual({ messageId: sent.id, version: 1, body: "First words", edited: false, unavailable: false });
  expect(reply.isOwn).toBe(true);
  expect((await f.send("carol", id, "x".repeat(2_001))).status).toBe(400);
  expect((await f.send("carol", id, "   ")).status).toBe(400);
  expect((await f.send("carol", id, "With a Meetup", { meetupId: randomUUID() })).status).toBe(400);
  const edited = await write("alice", path(id, `/messages/${sent.id}`), "PATCH", { body: "Edited words", expectedVersion: 1, operationKey: randomUUID() });
  expect(directMessageSchema.parse(await edited.json())).toMatchObject({ body: "Edited words", version: 2, edited: true });
  const stale = await write("alice", path(id, `/messages/${sent.id}`), "PATCH", { body: "Stale", expectedVersion: 1, operationKey: randomUUID() });
  expect(stale.status).toBe(409);
  expect(await f.code(stale)).toBe("CHAT_VERSION_CONFLICT");
  const notMine = await write("carol", path(id, `/messages/${sent.id}`), "PATCH", { body: "Mine now", expectedVersion: 2, operationKey: randomUUID() });
  expect(notMine.status).toBe(404);
  expect(await f.code(notMine)).toBe("DIRECT_MESSAGE_NOT_FOUND");
  const liked = await write("carol", path(id, `/messages/${sent.id}/reactions`), "PUT", { emoji: "like", active: true, operationKey: randomUUID() });
  expect(liked.status).toBe(200);
  expect(directMessageSchema.parse(await liked.json())).toMatchObject({ reactionRevision: 1, reactions: [{ emoji: "like", count: 1, isOwn: true }], version: 2 });
  const quoted = (await page("carol", id)).items.find((item) => item.id === reply.id);
  expect(quoted?.quote).toEqual({ messageId: sent.id, version: 2, body: "Edited words", edited: true, unavailable: false });
  const othersRemoval = await write("carol", path(id, `/messages/${sent.id}`), "DELETE", { expectedVersion: 2, operationKey: randomUUID() });
  expect(othersRemoval.status).toBe(404);
  expect((await write("alice", path(id, `/messages/${sent.id}`), "DELETE", { expectedVersion: 2, operationKey: randomUUID(), reason: "No" })).status).toBe(400);
  const removed = await write("alice", path(id, `/messages/${sent.id}`), "DELETE", { expectedVersion: 2, operationKey: randomUUID() });
  expect(directMessageSchema.parse(await removed.json())).toMatchObject({ body: null, removed: true, edited: false, version: 3, reactions: [], quote: null });
  const after = await page("carol", id);
  // The tombstone keeps its place in the timeline.
  expect(after.items.map(({ id: itemId }) => itemId).filter((itemId) => [sent.id, reply.id].includes(itemId))).toEqual([sent.id, reply.id]);
  expect(after.items.find((item) => item.id === reply.id)?.quote).toEqual({ messageId: sent.id, version: 3, body: null, edited: false, unavailable: true });
  expect(JSON.stringify(after)).not.toContain("Edited words");
  expect((await f.send("carol", id, "Quote removed", { quoteMessageId: sent.id })).status).toBe(404);
  expect((await write("carol", path(id, `/messages/${sent.id}/reactions`), "PUT", { emoji: "love", active: true, operationKey: randomUUID() })).status).toBe(404);
  const removedEdit = await write("alice", path(id, `/messages/${sent.id}`), "PATCH", { body: "Back", expectedVersion: 3, operationKey: randomUUID() });
  expect(removedEdit.status).toBe(409);
});

it("replays sends by operation key, rejects a changed payload, and returns the tombstone after removal", async () => {
  const id = await f.between("bob", "dave");
  const key = randomUUID();
  const sent = await f.message(await f.send("bob", id, "Once", {}, key));
  expect(await f.message(await f.send("bob", id, "Once", {}, key))).toEqual(sent);
  const changed = await f.send("bob", id, "Twice", {}, key);
  expect(changed.status).toBe(409);
  expect(await f.code(changed)).toBe("CREATE_OPERATION_CONFLICT");
  expect((await page("bob", id)).items.filter((item) => item.id === sent.id)).toHaveLength(1);
  // The same key from the other participant is a different operation.
  expect((await f.message(await f.send("dave", id, "Once", {}, key))).id).not.toBe(sent.id);
  expect((await write("bob", path(id, `/messages/${sent.id}`), "DELETE", { expectedVersion: 1, operationKey: randomUUID() })).status).toBe(200);
  expect(await f.message(await f.send("bob", id, "Once", {}, key))).toMatchObject({ id: sent.id, removed: true, body: null, version: 2 });
  expect((await f.send("bob", id, "Twice", {}, key)).status).toBe(409);
});

it("adds and removes the new reaction kinds for the two participants only", async () => {
  const id = await f.between("bob", "dave");
  const sent = await f.message(await f.send("bob", id, "React to this"));
  const react = (name: DirectName, emoji: string, active: boolean) =>
    write(name, path(id, `/messages/${sent.id}/reactions`), "PUT", { emoji, active, operationKey: randomUUID() });
  for (const emoji of ["laugh", "surprised", "folded-hands"]) {
    expect(directMessageSchema.parse(await (await react("dave", emoji, true)).json()).reactions).toContainEqual({ emoji, count: 1, isOwn: true });
    expect(directMessageSchema.parse(await (await react("bob", emoji, true)).json()).reactions).toContainEqual({ emoji, count: 2, isOwn: true });
    expect((await react("carol", emoji, true)).status).toBe(404);
  }
  expect(directMessageSchema.parse(await (await react("dave", "like", true)).json()).reactions.map((item) => item.emoji).sort())
    .toEqual(["folded-hands", "laugh", "like", "surprised"]);
  for (const emoji of ["laugh", "surprised", "folded-hands"]) {
    expect(directMessageSchema.parse(await (await react("dave", emoji, false)).json()).reactions).toContainEqual({ emoji, count: 1, isOwn: false });
    expect(directMessageSchema.parse(await (await react("bob", emoji, false)).json()).reactions.some((item) => item.emoji === emoji)).toBe(false);
  }
  expect((await react("dave", "wow", true)).status).toBe(400);
});

it("replays edit, removal, and reaction retries by receipt", async () => {
  const id = await f.between("bob", "dave");
  const sent = await f.message(await f.send("bob", id, "Retry me"));
  const editKey = randomUUID();
  const edit = { body: "Retried", expectedVersion: 1, operationKey: editKey };
  const first = directMessageSchema.parse(await (await write("bob", path(id, `/messages/${sent.id}`), "PATCH", edit)).json());
  const again = await write("bob", path(id, `/messages/${sent.id}`), "PATCH", edit);
  expect(again.status).toBe(200);
  expect(directMessageSchema.parse(await again.json())).toEqual(first);
  const conflict = await write("bob", path(id, `/messages/${sent.id}`), "PATCH", { ...edit, body: "Different" });
  expect(conflict.status).toBe(409);
  expect(await f.code(conflict)).toBe("MUTATION_OPERATION_CONFLICT");
  const react = { emoji: "celebrate", active: true, operationKey: randomUUID() };
  const reacted = directMessageSchema.parse(await (await write("dave", path(id, `/messages/${sent.id}/reactions`), "PUT", react)).json());
  expect(directMessageSchema.parse(await (await write("dave", path(id, `/messages/${sent.id}/reactions`), "PUT", react)).json())).toEqual(reacted);
  expect(reacted.reactionRevision).toBe(1);
  const removal = { expectedVersion: 2, operationKey: randomUUID() };
  const removed = directMessageSchema.parse(await (await write("bob", path(id, `/messages/${sent.id}`), "DELETE", removal)).json());
  const replayed = await write("bob", path(id, `/messages/${sent.id}`), "DELETE", removal);
  expect(replayed.status).toBe(200);
  expect(directMessageSchema.parse(await replayed.json())).toEqual(removed);
});

it("catches up through changes across pages, including missed edits, removals, and reactions", async () => {
  const id = await f.between("carol", "dave");
  const start = await page("dave", id);
  const one = await f.message(await f.send("carol", id, "One"));
  const two = await f.message(await f.send("carol", id, "Two"));
  await write("carol", path(id, `/messages/${one.id}`), "PATCH", { body: "One edited", expectedVersion: 1, operationKey: randomUUID() });
  await write("dave", path(id, `/messages/${two.id}/reactions`), "PUT", { emoji: "love", active: true, operationKey: randomUUID() });
  await write("carol", path(id, `/messages/${two.id}`), "DELETE", { expectedVersion: 1, operationKey: randomUUID() });
  const kinds: string[] = [];
  let after = start.changeCursor;
  let through: number | undefined;
  for (;;) {
    const response = await get("dave", path(id, `/changes?after=${after}&limit=2${through === undefined ? "" : `&through=${through}`}`));
    expect(response.status).toBe(200);
    const changes = directChangesSchema.parse(await response.json());
    through = changes.capturedCursor;
    kinds.push(...changes.changes.map((change) => change.kind));
    for (const change of changes.changes) expect(change.message.conversationId).toBe(id);
    if (changes.changes.some((change) => change.message.id === two.id)) {
      const latest = changes.changes.filter((change) => change.message.id === two.id).at(-1);
      expect(latest?.message).toMatchObject({ removed: true, body: null });
    }
    after = changes.nextCursor;
    if (!changes.hasMore) break;
  }
  expect(kinds).toEqual(["created", "created", "edited", "reaction-updated", "removed"]);
  expect(after).toBe(start.changeCursor + 5);
  const done = directChangesSchema.parse(await (await get("dave", path(id, `/changes?after=${after}`))).json());
  expect(done).toMatchObject({ changes: [], hasMore: false, resetRequired: false, feedHead: 2 });
  expect((await get("dave", path(id, `/changes?after=${after + 1}`))).status).toBe(400);
  expect((await get("dave", path(id, "/changes?after=x"))).status).toBe(400);
});

it("opens at the first unread with context, pages older and newer, and finds a linked message", async () => {
  const id = await f.between("owner", "carol");
  const sent: string[] = [];
  for (let index = 1; index <= 60; index += 1) sent.push((await f.message(await f.send("owner", id, `Message ${index}`))).id);
  expect((await write("carol", path(id, "/read"), "PUT", { sequence: 40 })).status).toBe(200);
  const snapshot = await page("carol", id);
  expect(snapshot).toMatchObject({ firstUnreadSequence: 41, unreadCount: 20, readSequence: 40, feedHead: 60, hasOlder: true, hasNewer: false });
  // Up to 24 messages of context before the first unread, then the unread ones.
  expect(snapshot.items.map(({ sequence }) => sequence)).toEqual(Array.from({ length: 44 }, (_, index) => index + 17));
  const older = await page("carol", id, "?beforeSequence=5&limit=10");
  expect(older.items.map(({ sequence }) => sequence)).toEqual([1, 2, 3, 4]);
  expect(older.hasOlder).toBe(false);
  const newer = await page("carol", id, "?afterSequence=55");
  expect(newer.items.map(({ sequence }) => sequence)).toEqual([56, 57, 58, 59, 60]);
  expect(newer.hasNewer).toBe(false);
  const target = sent[29];
  if (!target) throw new Error("Missing target");
  const around = await page("carol", id, `?around=${target}&limit=5`);
  expect(around.items.map(({ sequence }) => sequence)).toEqual([28, 29, 30, 31, 32]);
  const caughtUp = await page("owner", id);
  expect(caughtUp.firstUnreadSequence).toBeNull();
  expect(caughtUp.items.at(-1)?.sequence).toBe(60);
  expect((await page("carol", id, "?newest=true&limit=5")).items.map(({ sequence }) => sequence)).toEqual([56, 57, 58, 59, 60]);
  const foreign = await f.message(await f.send("alice", await f.between("alice", "carol"), "Not in this conversation"));
  const missing = await get("carol", path(id, `/messages?around=${foreign.id}`));
  expect(missing.status).toBe(404);
  expect(await f.code(missing)).toBe("DIRECT_MESSAGE_NOT_FOUND");
  expect((await get("carol", path(id, "/messages?limit=51"))).status).toBe(400);
  expect((await get("carol", path(id, `/messages?around=${target}&afterSequence=1`))).status).toBe(400);
});

it("counts only the other member's live messages as unread and keeps read positions monotonic across devices", async () => {
  const id = await f.between("owner", "dave");
  const before = await page("dave", id);
  await f.message(await f.send("dave", id, "My own"));
  const theirs = await f.message(await f.send("owner", id, "Theirs"));
  const removed = await f.message(await f.send("owner", id, "Gone"));
  await write("owner", path(id, `/messages/${removed.id}`), "DELETE", { expectedVersion: 1, operationKey: randomUUID() });
  const snapshot = await page("dave", id);
  expect(snapshot.unreadCount).toBe(1);
  expect(snapshot.firstUnreadSequence).toBe(theirs.sequence);
  expect((await f.header("dave", id)).unreadCount).toBe(1);
  const summary = directUnreadSummarySchema.parse(await (await get("dave", f.base() + "/summary")).json());
  expect(summary.unread).toBeGreaterThanOrEqual(1);
  const secondDevice = f.app.signIn(f.email("dave"));
  const read = await f.app.request(path(id, "/read"), { cookie: secondDevice, method: "PUT", json: { sequence: theirs.sequence } });
  expect(chatReadPositionSchema.parse(await read.json())).toEqual({ sequence: theirs.sequence });
  const backwards = await write("dave", path(id, "/read"), "PUT", { sequence: before.feedHead });
  expect(chatReadPositionSchema.parse(await backwards.json())).toEqual({ sequence: theirs.sequence });
  expect(chatReadPositionSchema.parse(await (await get("dave", path(id, "/read"))).json())).toEqual({ sequence: theirs.sequence });
  expect((await f.header("dave", id)).unreadCount).toBe(0);
  expect((await write("dave", path(id, "/read"), "PUT", { sequence: snapshot.feedHead + 1 })).status).toBe(400);
  expect((await write("dave", path(id, "/read"), "PUT", { sequence: -1 })).status).toBe(400);
  // The owner's read position is separate.
  expect(chatReadPositionSchema.parse(await (await get("owner", path(id, "/read"))).json())).toEqual({ sequence: 0 });
  const owner = f.app.db.select().from(directConversation).where(and(eq(directConversation.id, id), eq(directConversation.communityId, f.communityId))).get();
  expect(owner?.messageHead).toBe(snapshot.feedHead);
});
