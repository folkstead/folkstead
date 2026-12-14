import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { membership } from "#platform/api/schema";
import { chatChangesSchema, chatMessageSchema, chatPageSchema } from "../../../../libs/contracts/src/chat.js";
import { chatPinsPageSchema } from "#chat/contracts";
import { directChangesSchema, directMessagePageSchema } from "#direct-messages/contracts";
import { chatMessageReport, chatPollVote, directPollVote } from "../db/schema.js";
import { openDirectFixture } from "../testing/direct-messages.js";
import type { DirectFixture, DirectName } from "../testing/direct-messages.js";

let fixture: DirectFixture;
beforeAll(async () => { fixture = await openDirectFixture("chat-polls"); });
afterAll(async () => fixture?.close());

const feed = (name = "community", communityId = fixture.communityId) => `/api/communities/${communityId}/chat/${name}`;
const poll = { question: "What should we plant?", options: ["Peas", "Carrots"], showResultsWhileOpen: false };

function call(name: DirectName, path: string, method = "GET", json?: object, key: string = randomUUID()) {
  return fixture.app.request(path, {
    cookie: fixture.cookies[name], method, headers: { "idempotency-key": key }, ...(json ? { json } : {}),
  });
}

function create(name: DirectName, base: string, draft = poll, key?: string) {
  return call(name, base + "/messages", "POST", { poll: draft }, key);
}

function vote(name: DirectName, base: string, messageId: string, optionIndex: number, operationKey = randomUUID()) {
  return call(name, base + `/messages/${messageId}/poll`, "PUT", { action: "vote", optionIndex, operationKey });
}

function close(name: DirectName, base: string, messageId: string) {
  return call(name, base + `/messages/${messageId}/poll`, "PUT", { action: "close", operationKey: randomUUID() });
}

it("validates poll creation and writes one normal message for an exact retry", async () => {
  const base = feed();
  for (const options of [["Only one"], ["Peas", "peas "], ["Peas", "  "], Array.from({ length: 7 }, (_, i) => String(i))]) {
    expect((await create("alice", base, { ...poll, options })).status).toBe(400);
  }
  expect((await call("alice", base + "/messages", "POST", { poll, photoId: randomUUID() })).status).toBe(400);
  const key = randomUUID();
  const responses = await Promise.all([create("alice", base, poll, key), create("alice", base, poll, key)]);
  const messages = await Promise.all(responses.map((response) => {
    expect(response.status).toBe(201);
    return response.json().then((body: unknown) => chatMessageSchema.parse(body));
  }));
  expect(messages[0]?.id).toBe(messages[1]?.id);
  expect((await create("alice", base, { ...poll, showResultsWhileOpen: true }, key)).status).toBe(409);
});

it("keeps only the viewer's ballot private and reveals totals on close", async () => {
  const base = feed();
  const response = await create("alice", base);
  expect(response.status).toBe(201);
  const { id } = chatMessageSchema.parse(await response.json());
  const before = chatPageSchema.parse(await (await call("alice", base + "/messages")).json()).changeCursor;
  const first = await vote("bob", base, id, 0);
  expect(first.status).toBe(200);
  expect(await first.json()).toMatchObject({ poll: { selectedOptionIndex: 0, totals: null } });
  const ballotKey = randomUUID();
  expect((await vote("bob", base, id, 1, ballotKey)).status).toBe(200);
  expect((await vote("bob", base, id, 0, ballotKey)).status).toBe(409);
  const history = await call("alice", base + "/messages?around=" + id);
  const viewed = chatPageSchema.parse(await history.json()).items.find((message) => message.id === id);
  expect(viewed?.poll).toEqual({ options: poll.options, selectedOptionIndex: null, totals: null, closed: false, canClose: true, revision: 0 });
  const hiddenChanges = await call("alice", base + "/changes?after=" + before);
  expect(chatChangesSchema.parse(await hiddenChanges.json()).changes).toEqual([]);
  expect((await close("bob", base, id)).status).toBe(404);
  const ended = await close("owner", base, id);
  expect(ended.status).toBe(200);
  expect(await ended.json()).toMatchObject({ poll: { selectedOptionIndex: null, totals: [0, 1], closed: true, canClose: false } });
  expect((await vote("bob", base, id, 0)).status).toBe(409);
  expect((await vote("bob", base, id, 1, ballotKey)).status).toBe(200);
});

it("serializes close against a vote, and shows the final total even if requests race", async () => {
  const base = feed();
  const result = await create("alice", base, { ...poll, showResultsWhileOpen: true });
  expect(result.status).toBe(201);
  const { id } = chatMessageSchema.parse(await result.json());
  const before = chatPageSchema.parse(await (await call("alice", base + "/messages")).json()).changeCursor;
  const [voted, ended] = await Promise.all([vote("bob", base, id, 0), close("alice", base, id)]);
  expect([200, 409]).toContain(voted.status);
  expect(ended.status).toBe(200);
  expect(await ended.json()).toMatchObject({ poll: { closed: true, totals: [voted.status === 200 ? 1 : 0, 0] } });
  const changes = chatChangesSchema.parse(await (await call("alice", base + "/changes?after=" + before)).json());
  expect(changes.changes.at(-1)).toMatchObject({ kind: "poll-updated", message: { id, poll: { closed: true } } });
});

it("uses Announcement posting permission, active membership, and exact feed scope", async () => {
  const base = feed("announcements");
  expect((await create("alice", base)).status).toBe(404);
  const result = await create("owner", base);
  expect(result.status).toBe(201);
  const { id } = chatMessageSchema.parse(await result.json());
  expect((await vote("alice", feed(), id, 0)).status).toBe(404);
  expect((await vote("alice", feed("announcements", fixture.otherCommunityId), id, 0)).status).toBe(404);
  expect((await vote("alice", base, id, 2)).status).toBe(400);
  expect((await vote("alice", base, id, 0)).status).toBe(200);
  fixture.setStatus("dave", "suspended");
  try {
    expect((await vote("dave", base, id, 0)).status).toBe(404);
  } finally {
    fixture.setStatus("dave", "active");
  }
  const carol = fixture.member("carol");
  fixture.app.db.update(membership).set({ role: "admin" }).where(eq(membership.id, carol.id)).run();
  try {
    expect((await close("carol", base, id)).status).toBe(200);
  } finally {
    fixture.app.db.update(membership).set({ role: "member" }).where(eq(membership.id, carol.id)).run();
  }
  const feature = `/api/communities/${fixture.communityId}/features/announcements`;
  expect((await call("owner", feature, "PATCH", { mode: "off", expectedMode: "on" })).status).toBe(200);
  try {
    expect((await vote("alice", base, id, 0)).status).toBe(404);
    expect((await close("owner", base, id)).status).toBe(404);
  } finally {
    expect((await call("owner", feature, "PATCH", { mode: "on", expectedMode: "off" })).status).toBe(200);
  }
});

it("keeps direct polls inside their exact conversation, including for community owners", async () => {
  const conversation = await fixture.between("alice", "bob");
  const otherConversation = await fixture.between("alice", "carol");
  const base = fixture.base() + "/" + conversation;
  const result = await create("alice", base, { ...poll, showResultsWhileOpen: true });
  expect(result.status).toBe(201);
  const { id } = await fixture.message(result);
  expect((await vote("alice", fixture.base() + "/" + otherConversation, id, 0)).status).toBe(404);
  expect((await vote("carol", base, id, 0)).status).toBe(404);
  expect((await close("owner", base, id)).status).toBe(404);
  const voted = await vote("bob", base, id, 1);
  expect(voted.status).toBe(200);
  expect(await voted.json()).toMatchObject({ poll: { totals: [0, 1], selectedOptionIndex: 1 } });
  expect((await close("alice", base, id)).status).toBe(200);
  expect((await call("alice", base + "/messages/" + id, "DELETE", { expectedVersion: 1, operationKey: randomUUID() })).status).toBe(200);
  expect(fixture.app.db.select().from(directPollVote).where(eq(directPollVote.messageId, id)).all()).toHaveLength(0);
});

it("hides participation and changes in direct polls with close-only totals", async () => {
  const conversation = await fixture.between("alice", "bob");
  const base = fixture.base() + "/" + conversation;
  const { id } = await fixture.message(await create("alice", base));
  const snapshot = async () => directMessagePageSchema.parse(await (await call("alice", base + "/messages?around=" + id)).json());
  const before = await snapshot();
  const initialPoll = before.items.find((message) => message.id === id)?.poll;
  expect(initialPoll).toMatchObject({ selectedOptionIndex: null, totals: null, closed: false });
  expect((await vote("bob", base, id, 0)).status).toBe(200);
  expect((await vote("bob", base, id, 1)).status).toBe(200);
  const after = await snapshot();
  expect(after.items.find((message) => message.id === id)?.poll).toEqual(initialPoll);
  expect(after.changeCursor).toBe(before.changeCursor);
  const changes = async () => directChangesSchema.parse(await (await call("alice", base + "/changes?after=" + before.changeCursor)).json());
  expect((await changes()).changes).toEqual([]);
  expect((await close("alice", base, id)).status).toBe(200);
  const closed = await changes();
  expect(closed.changes).toHaveLength(1);
  expect(closed.changes[0]).toMatchObject({
    kind: "poll-updated", message: { id, poll: { totals: [0, 1], selectedOptionIndex: null, closed: true } },
  });
});

it("quotes, pins, and reports the poll as a message and clears its votes on removal", async () => {
  const base = feed();
  const result = await create("alice", base, { ...poll, showResultsWhileOpen: true });
  const { id } = chatMessageSchema.parse(await result.json());
  expect((await vote("bob", base, id, 0)).status).toBe(200);
  const reply = await call("bob", base + "/messages", "POST", { body: "I have seeds.", quoteMessageId: id });
  const replied = chatMessageSchema.parse(await reply.json());
  expect(replied.quote).toMatchObject({ body: poll.question, unavailable: false });
  expect((await call("owner", base + `/messages/${id}/pin`, "PUT", { pinned: true, operationKey: randomUUID() })).status).toBe(200);
  const pins = chatPinsPageSchema.parse(await (await call("bob", base + "/pins")).json());
  expect(pins.items.find((message) => message.id === id)?.poll?.totals).toEqual([1, 0]);
  expect((await call("bob", base + `/messages/${id}/reports`, "POST", { expectedMessageVersion: 1 })).status).toBe(201);
  const evidence = fixture.app.db.select().from(chatMessageReport).where(eq(chatMessageReport.messageId, id)).get();
  expect(evidence?.evidenceText).toBe("What should we plant?\n• Peas\n• Carrots");
  expect((await call("alice", base + `/messages/${id}`, "PATCH", { expectedVersion: 1, operationKey: randomUUID(), body: "New question" })).status).toBe(404);
  expect((await call("alice", base + `/messages/${id}`, "DELETE", { expectedVersion: 1, operationKey: randomUUID() })).status).toBe(200);
  expect(fixture.app.db.select().from(chatPollVote).where(eq(chatPollVote.messageId, id)).all()).toHaveLength(0);
  expect((await vote("bob", base, id, 1)).status).toBe(404);
  const page = chatPageSchema.parse(await (await call("bob", base + "/messages?around=" + replied.id)).json());
  expect(page.items.find((message) => message.id === replied.id)?.quote).toMatchObject({ body: null, unavailable: true });
});
