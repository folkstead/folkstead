import { randomUUID } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Sqlite from "better-sqlite3";
import { count, eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  directConversationListSchema, directMessagePageSchema, directUnreadSummarySchema,
} from "#direct-messages/contracts";
import type { DirectConversation } from "#direct-messages/contracts";
import { memberAccessListSchema } from "#members/contracts";
import { directBlock, directConversation, directMessage, directMessageReaction, directMute, directReadPosition } from "#direct-messages/api";
import { openDirectFixture } from "../testing/direct-messages.js";
import { membership } from "#platform/api/schema";
import type { DirectFixture, DirectName } from "../testing/direct-messages.js";

let f: DirectFixture;

beforeAll(async () => { f = await openDirectFixture("dm-access"); });
afterAll(async () => f?.close());

const path = (conversationId: string, suffix = "", id = f.communityId) => f.base(id) + `/${conversationId}${suffix}`;
const get = (name: DirectName, url: string) => f.app.request(url, { cookie: f.cookies[name] });
const write = (name: DirectName, url: string, method: string, json?: object) =>
  f.app.request(url, { cookie: f.cookies[name], method, ...(json ? { json } : {}) });
const featurePath = (id = f.communityId) => `/api/communities/${id}/features/direct-messages`;
const sendState = ({ canSend, sendBlockedReason, blockedByMe, muted }: DirectConversation) => ({ canSend, sendBlockedReason, blockedByMe, muted });
const summary = async (name: DirectName) => directUnreadSummarySchema.parse(await (await get(name, f.base() + "/summary")).json()).unread;

async function suspend(name: DirectName, status: "active" | "suspended") {
  const row = f.member(name);
  const response = await write("owner", `/api/communities/${f.communityId}/members/${row.id}/access`, "PATCH", { status, expectedAccessVersion: row.accessVersion });
  expect(response.status).toBe(200);
}

it("answers everyone but the two participants exactly as for a conversation that does not exist, on every route", async () => {
  const id = await f.between("alice", "bob");
  const theirs = await f.message(await f.send("bob", id, "Private hello"));
  const before = {
    messages: f.app.db.select({ value: count() }).from(directMessage).get()?.value,
    blocks: f.app.db.select({ value: count() }).from(directBlock).get()?.value,
    mutes: f.app.db.select({ value: count() }).from(directMute).get()?.value,
  };
  const routes = (conversationId: string, messageId: string) => [
    { method: "GET", suffix: "" },
    { method: "GET", suffix: "/messages" },
    { method: "GET", suffix: `/messages?around=${messageId}` },
    { method: "POST", suffix: "/messages", json: { body: "Intrude" }, key: true },
    { method: "PATCH", suffix: `/messages/${messageId}`, json: { body: "Changed", expectedVersion: 1, operationKey: randomUUID() } },
    { method: "DELETE", suffix: `/messages/${messageId}`, json: { expectedVersion: 1, operationKey: randomUUID() } },
    { method: "PUT", suffix: `/messages/${messageId}/reactions`, json: { emoji: "like", active: true, operationKey: randomUUID() } },
    { method: "GET", suffix: `/messages/${messageId}/report-preview` },
    { method: "POST", suffix: `/messages/${messageId}/reports`, json: { expectedMessageVersion: 1 }, key: true },
    { method: "GET", suffix: "/changes" },
    { method: "GET", suffix: "/read" },
    { method: "PUT", suffix: "/read", json: { sequence: 0 } },
    { method: "PUT", suffix: "/block" },
    { method: "DELETE", suffix: "/block" },
    { method: "PUT", suffix: "/mute" },
    { method: "DELETE", suffix: "/mute" },
  ].map((route) => ({ ...route, path: `/${conversationId}${route.suffix}` }));
  const call = async (cookie: string | undefined, community: string, route: ReturnType<typeof routes>[number]) => {
    const response = await f.app.request(f.base(community) + route.path, {
      method: route.method, ...(cookie ? { cookie } : {}), ...(route.json ? { json: route.json } : {}),
      ...(route.key ? { headers: { "idempotency-key": randomUUID() } } : {}),
    });
    const body: unknown = await response.json();
    return [response.status, body];
  };
  const missing = routes(randomUUID(), randomUUID());
  const existing = routes(id, theirs.id);
  const callers: Array<[string, string, string]> = [
    ["third member", f.cookies.carol, f.communityId],
    ["community owner", f.cookies.owner, f.communityId],
    ["platform staff", f.cookies.staff, f.communityId],
    ["member of another community", f.cookies.other, f.communityId],
    ["owner of another community there", f.cookies.other, f.otherCommunityId],
    ["same login in a second community", f.cookies.alice, f.otherCommunityId],
  ];
  for (const [index, route] of existing.entries()) {
    const missingRoute = missing[index];
    if (!missingRoute) throw new Error("Missing route pair");
    const reference = await call(f.cookies.carol, f.communityId, missingRoute);
    expect(reference).toEqual([404, { code: "DIRECT_CONVERSATION_NOT_FOUND" }]);
    for (const [label, cookie, community] of callers) {
      expect({ label, route: route.method + route.suffix, result: await call(cookie, community, route) })
        .toEqual({ label, route: route.method + route.suffix, result: reference });
      expect(await call(cookie, community, missingRoute)).toEqual(reference);
    }
    expect(await call(undefined, f.communityId, route)).toEqual(await call(undefined, f.communityId, missingRoute));
    expect((await call(undefined, f.communityId, route))[0]).toBe(401);
  }
  expect({
    messages: f.app.db.select({ value: count() }).from(directMessage).get()?.value,
    blocks: f.app.db.select({ value: count() }).from(directBlock).get()?.value,
    mutes: f.app.db.select({ value: count() }).from(directMute).get()?.value,
  }).toEqual(before);
  // Outsiders cannot list or stream a community's direct messages either.
  for (const suffix of ["", "/summary", "/events"]) {
    for (const name of ["staff", "other"] as const) expect([(await get(name, f.base() + suffix)).status]).toEqual([404]);
  }
  // A member's own list never names a conversation they are not in.
  const carolList = directConversationListSchema.parse(await (await get("carol", f.base())).json());
  expect(carolList.items.map((item) => item.id)).not.toContain(id);
}, 30_000);

it("ends a suspended participant's access at once and restores history and read position with the membership", async () => {
  const id = await f.between("carol", "dave");
  const first = await f.message(await f.send("carol", id, "Before suspension"));
  const own = await f.message(await f.send("carol", id, "Mine to remove"));
  expect((await write("dave", path(id, "/read"), "PUT", { sequence: first.sequence })).status).toBe(200);
  await suspend("dave", "suspended");
  for (const suffix of ["", "/messages", "/read", "/changes"]) {
    const denied = await get("dave", path(id, suffix));
    expect([denied.status, await denied.json()]).toEqual([404, { code: "DIRECT_CONVERSATION_NOT_FOUND" }]);
  }
  expect((await get("dave", f.base())).status).toBe(404);
  const view = await f.header("carol", id);
  expect(view).toMatchObject({ otherMember: { membershipId: f.member("dave").id, displayName: null }, canSend: false, sendBlockedReason: "unavailable" });
  const history = directMessagePageSchema.parse(await (await get("carol", path(id, "/messages"))).json());
  expect(history.items.map((item) => item.body)).toEqual(["Before suspension", "Mine to remove"]);
  const send = await f.send("carol", id, "Hello?");
  expect(send.status).toBe(409);
  expect(await f.code(send)).toBe("DIRECT_CONVERSATION_UNAVAILABLE");
  expect((await write("carol", path(id, `/messages/${own.id}`), "DELETE", { expectedVersion: 1, operationKey: randomUUID() })).status).toBe(200);
  await suspend("dave", "active");
  expect((await f.header("dave", id)).otherMember.displayName).toBe("Carol");
  expect(await (await get("dave", path(id, "/read"))).json()).toEqual({ sequence: first.sequence });
  const restored = directMessagePageSchema.parse(await (await get("dave", path(id, "/messages"))).json());
  expect(restored.items.map((item) => item.id)).toEqual([first.id, own.id]);
  expect((await f.header("carol", id))).toMatchObject({ canSend: true, sendBlockedReason: null, otherMember: { displayName: "Dave" } });
});

it("hides every Direct Messages route while the owner has it off, and returns conversations, read positions, mutes, blocks, and reports with it", async () => {
  const id = await f.between("alice", "carol");
  const mine = await f.message(await f.send("alice", id, "Before the switch"));
  const theirs = await f.message(await f.send("carol", id, "Reply before the switch"));
  expect((await write("carol", path(id, "/read"), "PUT", { sequence: mine.sequence })).status).toBe(200);
  expect((await write("carol", path(id, "/mute"), "PUT")).status).toBe(200);
  const blockedId = await f.between("alice", "dave");
  await f.message(await f.send("alice", blockedId, "Before the block"));
  expect((await write("dave", path(blockedId, "/block"), "PUT")).status).toBe(200);
  const reported = await f.app.request(path(id, `/messages/${mine.id}/reports`), {
    cookie: f.cookies.carol, headers: { "idempotency-key": randomUUID() }, json: { expectedMessageVersion: 1, reason: "Unkind" },
  });
  expect(reported.status).toBe(201);
  const reportId = z.object({ id: z.string() }).parse(await reported.json()).id;
  const otherId = await f.between("alice", "bob", f.otherCommunityId);
  expect((await write("owner", featurePath(), "PATCH", { mode: "off", expectedMode: "on" })).status).toBe(200);
  try {
    for (const name of ["alice", "carol"] as const) {
      for (const [method, url, json] of [
        ["GET", f.base()], ["GET", f.base() + "/summary"], ["GET", f.base() + "/events"], ["HEAD", f.base() + "/events"],
        ["POST", f.base(), { memberId: f.member(name === "alice" ? "carol" : "alice").id }],
        ["GET", path(id)], ["GET", path(id, "/messages")], ["GET", path(id, "/changes")], ["GET", path(id, "/read")],
        ["POST", path(id, "/messages"), { body: "After the switch" }],
        ["PATCH", path(id, `/messages/${mine.id}`), { body: "Edit", expectedVersion: 1, operationKey: randomUUID() }],
        ["DELETE", path(id, `/messages/${mine.id}`), { expectedVersion: 1, operationKey: randomUUID() }],
        ["PUT", path(id, `/messages/${theirs.id}/reactions`), { emoji: "like", active: true, operationKey: randomUUID() }],
        ["PUT", path(id, "/read"), { sequence: theirs.sequence }], ["PUT", path(id, "/mute")], ["DELETE", path(id, "/mute")],
        ["PUT", path(id, "/block")], ["DELETE", path(id, "/block")],
        ["GET", path(id, `/messages/${mine.id}/report-preview`)], ["POST", path(id, `/messages/${mine.id}/reports`), { expectedMessageVersion: 1 }],
      ] as const satisfies ReadonlyArray<readonly [string, string, object?]>) {
        const response = await f.app.request(url, {
          method, cookie: f.cookies[name], headers: { "idempotency-key": randomUUID() }, ...(json ? { json } : {}),
        });
        expect([name, method, url, response.status]).toEqual([name, method, url, 404]);
        if (method !== "HEAD") expect(await f.code(response)).toBe("COMMUNITY_NOT_FOUND");
      }
    }
    // The owner still reviews the report already made, with the reported text.
    const report = await get("owner", `/api/communities/${f.communityId}/chat/reports/${reportId}`);
    expect(report.status).toBe(200);
    expect(await report.text()).toContain("Before the switch");
    // Another community keeps its own switch.
    expect((await f.send("alice", otherId, "Still on here", {}, randomUUID(), f.otherCommunityId)).status).toBe(201);
    expect((await get("alice", f.base(f.otherCommunityId))).status).toBe(200);
  } finally {
    expect((await write("owner", featurePath(), "PATCH", { mode: "on", expectedMode: "off" })).status).toBe(200);
  }
  const page = directMessagePageSchema.parse(await (await get("carol", path(id, "/messages"))).json());
  expect(page.items.map((item) => item.id)).toEqual([mine.id, theirs.id]);
  expect(await (await get("carol", path(id, "/read"))).json()).toEqual({ sequence: mine.sequence });
  expect((await f.header("carol", id)).muted).toBe(true);
  expect(sendState(await f.header("dave", blockedId))).toMatchObject({ blockedByMe: true, canSend: false });
  expect(directConversationListSchema.parse(await (await get("alice", f.base())).json()).items.map((item) => item.id)).toEqual(expect.arrayContaining([id, blockedId]));
  expect((await f.send("alice", id, "Back on")).status).toBe(201);
  expect((await write("carol", path(id, "/mute"), "DELETE")).status).toBe(200);
  expect((await write("dave", path(blockedId, "/block"), "DELETE")).status).toBe(200);
});

it("lets only the owner switch Direct Messages", async () => {
  for (const name of ["alice", "staff", "other"] as const) {
    expect((await write(name, featurePath(), "PATCH", { mode: "off", expectedMode: "on" })).status).toBe(404);
  }
  expect((await get("alice", f.base())).status).toBe(200);
});

it("turns direct messages on for communities that existed before the migration", () => {
  const directory = mkdtempSync(join(tmpdir(), "folkstead-dm-migration-"));
  const sqlite = new Sqlite(join(directory, "migration.sqlite"));
  try {
    const folder = "apps/api/migrations";
    const apply = (file: string) => {
      for (const statement of readFileSync(join(folder, file), "utf8").split("--> statement-breakpoint")) if (statement.trim()) sqlite.exec(statement);
    };
    const files = readdirSync(folder).filter((file) => file.endsWith(".sql")).sort();
    const migration = files.find((name) => name.endsWith("_direct_messages.sql"));
    if (!migration) throw new Error("Missing the direct messages migration");
    for (const file of files.filter((name) => name < migration)) apply(file);
    sqlite.prepare("insert into community (id, slug, name, purpose, guidelines, theme, created_at) values (?, ?, ?, ?, ?, ?, ?)")
      .run(randomUUID(), "existing", "Existing", "Purpose", "Kind", "grove", Date.now());
    apply(migration);
    const row = z.object({ direct_messages: z.string() }).parse(sqlite.prepare("select direct_messages from community where slug = 'existing'").get());
    expect(row.direct_messages).toBe("on");
  } finally {
    sqlite.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

it("stops both sides sending while either blocks, and shows the blocked member only what a departure shows", async () => {
  const id = await f.between("alice", "bob");
  const fromAlice = await f.message(await f.send("alice", id, "Alice speaks"));
  const fromBob = await f.message(await f.send("bob", id, "Bob speaks"));
  const blocked = await f.conversation(await write("alice", path(id, "/block"), "PUT"));
  expect(sendState(blocked)).toEqual({ canSend: false, sendBlockedReason: "unavailable", blockedByMe: true, muted: false });
  const bobView = await f.header("bob", id);
  // The departed-member case: Dave is suspended in Carol and Dave's conversation.
  const departed = await f.between("carol", "dave");
  f.setStatus("dave", "suspended");
  try {
    const carolView = await f.header("carol", departed);
    expect(sendState(bobView)).toEqual(sendState(carolView));
    const blockedSend = await f.send("bob", id, "Hello?");
    const departedSend = await f.send("carol", departed, "Hello?");
    expect([blockedSend.status, await blockedSend.json()]).toEqual([departedSend.status, await departedSend.json()]);
  } finally { f.setStatus("dave", "active"); }
  const attempts = [
    await f.send("alice", id, "Blocked"),
    await write("bob", path(id, `/messages/${fromBob.id}`), "PATCH", { body: "Edited", expectedVersion: 1, operationKey: randomUUID() }),
    await write("bob", path(id, `/messages/${fromAlice.id}/reactions`), "PUT", { emoji: "like", active: true, operationKey: randomUUID() }),
    await write("alice", path(id, `/messages/${fromBob.id}/reactions`), "PUT", { emoji: "like", active: true, operationKey: randomUUID() }),
    ...await Promise.all(["laugh", "surprised", "folded-hands"].map((emoji) => write("bob", path(id, `/messages/${fromAlice.id}/reactions`), "PUT", { emoji, active: true, operationKey: randomUUID() }))),
  ];
  for (const response of attempts) expect([response.status, await f.code(response)]).toEqual([409, "DIRECT_CONVERSATION_UNAVAILABLE"]);
  expect((await get("bob", path(id, "/messages"))).status).toBe(200);
  expect((await get("alice", path(id, "/messages"))).status).toBe(200);
  expect((await get("bob", path(id, `/messages/${fromAlice.id}/report-preview`))).status).toBe(200);
  expect((await write("bob", path(id, "/mute"), "PUT")).status).toBe(200);
  expect((await write("bob", path(id, "/mute"), "DELETE")).status).toBe(200);
  expect((await write("bob", path(id, `/messages/${fromBob.id}`), "DELETE", { expectedVersion: 1, operationKey: randomUUID() })).status).toBe(200);
  // Opening the conversation from the picker still works for the blocked member.
  expect(sendState(await f.conversation(await f.open("bob", f.member("alice").id)))).toEqual(sendState(bobView));
  // A block applies in one community only.
  const elsewhere = await f.between("bob", "alice", f.otherCommunityId);
  expect((await f.send("bob", elsewhere, "Hi in the other community", {}, randomUUID(), f.otherCommunityId)).status).toBe(201);
  // Mutual blocks: sending resumes only when neither remains.
  expect((await f.conversation(await write("bob", path(id, "/block"), "PUT"))).blockedByMe).toBe(true);
  expect(sendState(await f.conversation(await write("alice", path(id, "/block"), "DELETE"))))
    .toEqual({ canSend: false, sendBlockedReason: "unavailable", blockedByMe: false, muted: false });
  expect((await f.send("alice", id, "Still blocked")).status).toBe(409);
  expect(sendState(await f.conversation(await write("bob", path(id, "/block"), "DELETE"))))
    .toEqual({ canSend: true, sendBlockedReason: null, blockedByMe: false, muted: false });
  expect((await f.send("alice", id, "Unblocked")).status).toBe(201);
  // Owners and staff learn nothing about blocks.
  expect((await write("alice", path(id, "/block"), "PUT")).status).toBe(200);
  const access = await get("owner", `/api/communities/${f.communityId}/members/access`);
  const accessText = await access.text();
  expect(memberAccessListSchema.parse(JSON.parse(accessText)).members.length).toBeGreaterThan(0);
  for (const [name, url] of [["owner", `/api/communities/${f.communityId}/chat/reports`], ["staff", "/api/staff/chat-reports"]] as const) {
    const text = await (await get(name, url)).text();
    expect(text).not.toContain(id);
    expect(text.toLowerCase()).not.toContain("block");
  }
  expect(accessText).not.toContain(id);
  expect(accessText.toLowerCase()).not.toContain("block");
  expect((await write("alice", path(id, "/block"), "DELETE")).status).toBe(200);
});

it("mutes privately: the conversation keeps its unread count but leaves the navigation total", async () => {
  const id = await f.between("bob", "carol");
  const base = await summary("carol");
  await f.message(await f.send("bob", id, "One"));
  await f.message(await f.send("bob", id, "Two"));
  expect(await summary("carol")).toBe(base + 2);
  const muted = await f.conversation(await write("carol", path(id, "/mute"), "PUT"));
  expect(muted).toMatchObject({ muted: true, unreadCount: 2 });
  expect(await summary("carol")).toBe(base);
  const listed = directConversationListSchema.parse(await (await get("carol", f.base())).json()).items.find((item) => item.id === id);
  expect(listed).toMatchObject({ muted: true, unreadCount: 2 });
  expect((await f.header("bob", id)).muted).toBe(false);
  expect((await f.conversation(await write("carol", path(id, "/mute"), "PUT"))).muted).toBe(true);
  expect((await f.conversation(await write("carol", path(id, "/mute"), "DELETE"))).muted).toBe(false);
  expect(await summary("carol")).toBe(base + 2);
});

it("never shows direct messages in any shared feed, search, pin, or unread response", async () => {
  const marker = "Isolation marker " + randomUUID();
  const community = `/api/communities/${f.communityId}`;
  const shared = [
    community + "/chat/community/messages", community + "/chat/announcements/messages",
    community + "/chat/community/changes", community + "/chat/announcements/changes",
    community + `/chat/search?q=${encodeURIComponent(marker)}`, community + "/chat/search?q=Isolation",
    community + "/chat/community/pins", community + "/chat/announcements/pins", community + "/chat/unread",
    "/api/me/communities/dashboard",
  ];
  const names = ["owner", "alice", "bob", "carol"] as const;
  const snapshot = async () => Promise.all(names.flatMap((name) => shared.map(async (url) => {
    const response = await get(name, url);
    return { name, url, status: response.status, body: await response.text() };
  })));
  const before = await snapshot();
  const id = await f.between("alice", "carol");
  const sent = await f.message(await f.send("alice", id, marker));
  await f.message(await f.send("carol", id, marker + " reply", { quoteMessageId: sent.id }));
  await write("carol", path(id, `/messages/${sent.id}/reactions`), "PUT", { emoji: "love", active: true, operationKey: randomUUID() });
  await write("alice", path(id, `/messages/${sent.id}`), "PATCH", { body: marker + " edited", expectedVersion: 1, operationKey: randomUUID() });
  await write("carol", path(id, "/read"), "PUT", { sequence: sent.sequence });
  const after = await snapshot();
  expect(after).toEqual(before);
  for (const { body } of after) expect(body).not.toContain(marker);
});

it("rejects rows that reference another community's conversation or break the pair rule", () => {
  const db = f.app.db;
  const conversation = db.select().from(directConversation).where(eq(directConversation.communityId, f.communityId)).get();
  const message = conversation && db.select().from(directMessage).where(eq(directMessage.conversationId, conversation.id)).get();
  if (!conversation || !message) throw new Error("Missing direct-message fixture");
  const elsewhere = f.member("alice", f.otherCommunityId);
  const now = new Date();
  const foreignKey = /FOREIGN KEY/;
  expect(() => db.insert(directMessage).values({
    id: randomUUID(), communityId: f.otherCommunityId, conversationId: conversation.id, authorId: elsewhere.id, createOperationKey: randomUUID(),
    createFingerprint: "x", sequence: 999, body: "Cross", createdAt: now, updatedAt: now,
  }).run()).toThrow(foreignKey);
  expect(() => db.insert(directMessage).values({
    id: randomUUID(), communityId: f.communityId, conversationId: conversation.id, authorId: elsewhere.id, createOperationKey: randomUUID(),
    createFingerprint: "x", sequence: 999, body: "Foreign author", createdAt: now, updatedAt: now,
  }).run()).toThrow(foreignKey);
  expect(() => db.insert(directMessageReaction).values({
    communityId: f.otherCommunityId, conversationId: conversation.id, messageId: message.id, memberId: elsewhere.id, emoji: "like",
  }).run()).toThrow(foreignKey);
  expect(() => db.insert(directReadPosition).values({
    communityId: f.otherCommunityId, conversationId: conversation.id, memberId: elsewhere.id, sequence: 1, updatedAt: now,
  }).run()).toThrow(foreignKey);
  expect(() => db.insert(directMute).values({ communityId: f.otherCommunityId, conversationId: conversation.id, memberId: elsewhere.id }).run()).toThrow(foreignKey);
  expect(() => db.insert(directBlock).values({
    communityId: f.otherCommunityId, conversationId: conversation.id, blockerId: elsewhere.id, createdAt: now,
  }).run()).toThrow(foreignKey);
  const pair = { communityId: f.communityId, createOperationKey: randomUUID(), createFingerprint: "x", createdAt: now, lastActivityAt: now };
  expect(() => db.insert(directConversation).values({
    ...pair, id: randomUUID(), lowMemberId: conversation.lowMemberId, highMemberId: conversation.highMemberId, createdById: conversation.lowMemberId,
  }).run()).toThrow(/UNIQUE/);
  expect(() => db.insert(directConversation).values({
    ...pair, id: randomUUID(), lowMemberId: conversation.highMemberId, highMemberId: conversation.lowMemberId, createdById: conversation.lowMemberId,
  }).run()).toThrow(/CHECK/);
  const third = db.select().from(membership).where(eq(membership.id, f.member("owner").id)).get();
  if (!third) throw new Error("Missing owner membership");
  const [low, high] = [f.member("dave").id, third.id].sort();
  if (!low || !high) throw new Error("Missing pair");
  expect(() => db.insert(directConversation).values({
    ...pair, id: randomUUID(), lowMemberId: low, highMemberId: high, createdById: f.member("carol").id,
  }).run()).toThrow(/CHECK/);
  expect(() => db.insert(directConversation).values({
    ...pair, id: randomUUID(), lowMemberId: low, highMemberId: low, createdById: low,
  }).run()).toThrow(/CHECK/);
});

it("keeps a conversation's last line out of Home, Your Communities, unread totals, and the server's log", async () => {
  const written = [vi.spyOn(console, "log"), vi.spyOn(console, "warn"), vi.spyOn(console, "error")];
  try {
    const id = await f.between("alice", "bob");
    const secret = "Meet me by the old oak";
    await f.message(await f.send("alice", id, secret));
    expect((await f.header("bob", id)).lastMessage).toEqual({ kind: "text", isOwn: false, text: secret });
    for (const url of [`/api/communities/${f.communityId}/home`, "/api/me/communities/dashboard", f.base() + "/summary", `/api/communities/${f.communityId}/chat/unread`]) {
      const response = await get("bob", url);
      expect(response.status, url).toBe(200);
      const body = await response.text();
      expect(body, url).not.toContain(secret);
      expect(body, url).not.toContain("lastMessage");
    }
    expect(JSON.stringify(written.map((spy) => spy.mock.calls))).not.toContain(secret);
  } finally { vi.restoreAllMocks(); }
});
