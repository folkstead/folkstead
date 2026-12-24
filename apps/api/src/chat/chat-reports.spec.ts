import { randomUUID } from "node:crypto";
import { and, count, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { z } from "zod";
import { chatPinsPageSchema, chatSearchPageSchema } from "#chat/contracts";
import { chatChangesSchema, chatMessageSchema, chatPageSchema } from "../../../../libs/contracts/src/chat.js";
import type { ChatMessage } from "../../../../libs/contracts/src/chat.js";
import { chatReportDailyLimit, chatReportDetailSchema, chatReportListSchema, chatReportMineSchema, chatReportPreviewSchema, chatReportReceiptSchema, chatReportSummarySchema } from "#chat/contracts";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { meetupWriteResultSchema } from "../../../../libs/contracts/src/meetup.js";
import { chatChange, chatFeedHead, chatMessageReport } from "../db/schema.js";
import { openTestApp } from "../testing/test-app.js";
import { membership, user } from "#platform/api/schema";
import type { TestApp } from "../testing/test-app.js";
import { mailedLink } from "#platform/api-testing";

const members = ["owner", "second", "alice", "bob", "carol", "dave", "erin", "frank"] as const;
type Name = typeof members[number];
const names: Record<Name, string> = { owner: "Owner", second: "Second", alice: "Alice", bob: "Bob", carol: "Carol", dave: "Dave", erin: "Erin", frank: "Frank" };
const email = (name: Name | "other") => `report-${name}@example.test`;
const day = 86_400_000;
let app: TestApp;
let cookies: Record<Name | "other", string>;
let communityId: string;
let otherCommunityId: string;

const base = (feed = "community", id = communityId) => `/api/communities/${id}/chat/${feed}`;
const reportsPath = (suffix = "", id = communityId) => `/api/communities/${id}/chat/reports${suffix}`;
const get = (path: string, cookie: string) => app.request(path, { cookie });
const put = (path: string, cookie: string, json: object, method: string) => app.request(path, { cookie, method, json });

async function createCommunity(name: string, cookie: string) {
  const response = await app.request("/api/communities", {
    cookie, headers: { "idempotency-key": randomUUID() },
    json: { name, purpose: "Talk together", guidelines: "Be kind.", theme: "grove", displayName: "Owner" },
  });
  expect(response.status).toBe(201);
  return communitySchema.parse(await response.json()).id;
}

async function join(id: string, address: string, cookie: string, displayName: string, inviter: string) {
  expect((await app.request(`/api/communities/${id}/invitations`, { cookie: inviter, json: { email: address } })).status).toBe(201);
  const mail = app.inbox.messages.findLast((item) => item.to === address);
  const token = mail ? mailedLink(mail.text).pathname.split("/").at(-1) : undefined;
  if (!token) throw new Error("Missing invitation token");
  const accepted = await app.request(`/api/invitations/${token}/accept`, { cookie, json: { displayName, guidelinesAccepted: true, guidelines: "Be kind." } });
  expect(accepted.status).toBe(201);
}

function member(name: Name | "other", id = communityId) {
  const account = app.db.select().from(user).where(eq(user.email, email(name))).get();
  const row = account ? app.db.select().from(membership).where(and(eq(membership.communityId, id), eq(membership.accountId, account.id))).get() : undefined;
  if (!row) throw new Error("Missing membership for " + name);
  return row;
}
const setRole = (name: Name, role: "owner" | "member") => app.db.update(membership).set({ role }).where(eq(membership.id, member(name).id)).run();

async function post(body: string, name: Name | "other", extra: object = {}, id = communityId): Promise<ChatMessage> {
  const response = await app.request(base("community", id) + "/messages", { cookie: cookies[name], headers: { "idempotency-key": randomUUID() }, json: { body, ...extra } });
  expect(response.status).toBe(201);
  return chatMessageSchema.parse(await response.json());
}

const submit = (messageId: string, name: Name | "other", json: object = { expectedMessageVersion: 1 }, key: string = randomUUID(), feed = "community", id = communityId) =>
  app.request(base(feed, id) + `/messages/${messageId}/reports`, { cookie: cookies[name], headers: { "idempotency-key": key }, json });
const preview = (messageId: string, name: Name | "other", feed = "community", id = communityId) =>
  get(base(feed, id) + `/messages/${messageId}/report-preview`, cookies[name]);
const resolve = (reportId: string, name: Name | "other", json: object, key: string = randomUUID(), id = communityId) =>
  app.request(reportsPath(`/${reportId}/resolve`, id), { cookie: cookies[name], headers: { "idempotency-key": key }, json });
const receipt = async (response: Response, status = 201) => {
  expect(response.status).toBe(status);
  return chatReportReceiptSchema.parse(await response.json());
};
const list = async (name: Name | "other", query = "", id = communityId) => {
  const response = await get(reportsPath(query, id), cookies[name]);
  expect(response.status).toBe(200);
  return chatReportListSchema.parse(await response.json());
};
const summary = async (name: Name | "other", id = communityId) => chatReportSummarySchema.parse(await (await get(reportsPath("/summary", id), cookies[name])).json());
const code = async (response: Response) => z.looseObject({ code: z.string().optional() }).parse(await response.json()).code;
const rows = () => app.db.select().from(chatMessageReport).all();
const row = (id: string) => {
  const found = app.db.select().from(chatMessageReport).where(eq(chatMessageReport.id, id)).get();
  if (!found) throw new Error("Missing report " + id);
  return found;
};
const changeCount = () => app.db.select({ value: count() }).from(chatChange).get()?.value ?? 0;

let ownerMessage: ChatMessage;
let bobFirst: ChatMessage;
let firstReport: { id: string; key: string };
const schedule = {
  title: "Report coffee", description: "Details", localStart: "2040-01-15T15:00", planningZone: "America/New_York",
  utcOffsetMinutes: -300, durationMinutes: 60, mode: "in-person", location: "Community room",
};

beforeAll(async () => {
  app = await openTestApp();
  const accounts: Array<Name | "other"> = [...members, "other"];
  for (const name of accounts) await app.register(email(name));
  cookies = { owner: "", second: "", alice: "", bob: "", carol: "", dave: "", erin: "", frank: "", other: "" };
  for (const name of accounts) cookies[name] = await app.signIn(email(name));
  communityId = await createCommunity("Reports community", cookies.owner);
  otherCommunityId = await createCommunity("Other reports community", cookies.other);
  for (const name of ["second", "alice", "bob", "carol", "erin", "frank"] as const) await join(communityId, email(name), cookies[name], names[name], cookies.owner);
  await join(otherCommunityId, email("owner"), cookies.owner, "Owner elsewhere", cookies.other);
});

afterAll(async () => app?.close());

it("names the audience before submitting without revealing who the reviewers are", async () => {
  ownerMessage = await post("The owner speaks", "owner");
  bobFirst = await post("Bob first words", "bob");
  const open = chatReportPreviewSchema.parse(await (await preview(bobFirst.id, "alice")).json());
  expect(open).toEqual({ audience: "owners", messageVersion: 1, hasOpenReport: false, evidenceDays: 30, backupDays: 30 });
  // The only owner has nobody to review a report about them, and no platform staff are configured.
  expect(chatReportPreviewSchema.parse(await (await preview(ownerMessage.id, "alice")).json()).audience).toBe("unavailable");
  const own = await preview(bobFirst.id, "bob");
  expect(own.status).toBe(400);
  expect(await code(own)).toBe("CHAT_REPORT_OWN_MESSAGE");
  expect(await code(await preview(randomUUID(), "alice"))).toBe("CHAT_MESSAGE_NOT_FOUND");
  expect((await preview(bobFirst.id, "alice", "nope")).status).toBe(400);
  expect(await code(await preview(bobFirst.id, "other"))).toBe("COMMUNITY_NOT_FOUND");
});

it("refuses a report that nobody can review and stores nothing", async () => {
  const refused = await submit(ownerMessage.id, "alice");
  expect(refused.status).toBe(409);
  expect(await code(refused)).toBe("CHAT_REPORT_NO_REVIEWER");
  expect(rows()).toHaveLength(0);
});

it("stores a snapshot of the reported version apart from the live message and emits nothing", async () => {
  const before = { head: app.db.select().from(chatFeedHead).where(and(eq(chatFeedHead.communityId, communityId), eq(chatFeedHead.feed, "community"))).get(), changes: changeCount() };
  const timelineBefore = await (await get(base() + "/messages", cookies.bob)).text();
  const key = randomUUID();
  const made = await receipt(await submit(bobFirst.id, "alice", { expectedMessageVersion: 1, reason: "  This was unkind  " }, key));
  firstReport = { id: made.id, key };
  expect(made).toMatchObject({ feed: "community", messageId: bobFirst.id, status: "open" });
  expect(Date.parse(made.expiresAt) - Date.parse(made.submittedAt)).toBe(30 * day);
  expect(row(made.id)).toMatchObject({
    communityId, feed: "community", messageId: bobFirst.id, messageVersion: 1, evidenceText: "Bob first words", reason: "This was unkind",
    reporterId: member("alice").id, reportedId: member("bob").id, audience: "owners", status: "open", version: 1, attachmentKind: null,
  });
  expect(app.db.select().from(chatFeedHead).where(and(eq(chatFeedHead.communityId, communityId), eq(chatFeedHead.feed, "community"))).get()).toEqual(before.head);
  expect(changeCount()).toBe(before.changes);
  // The reported author sees no trace: same timeline, no changes, still searchable, nothing pinned.
  expect(await (await get(base() + "/messages", cookies.bob)).text()).toBe(timelineBefore);
  const changes = chatChangesSchema.parse(await (await get(base() + "/changes", cookies.bob)).json());
  expect(changes.changes.every((change) => change.message.id !== made.id)).toBe(true);
  expect(chatSearchPageSchema.parse(await (await get(`/api/communities/${communityId}/chat/search?q=${encodeURIComponent("unkind")}`, cookies.bob)).json()).items).toEqual([]);
  expect(chatPinsPageSchema.parse(await (await get(base() + "/pins", cookies.bob)).json()).items).toEqual([]);
  expect(JSON.stringify(chatPageSchema.parse(JSON.parse(timelineBefore)))).not.toContain("unkind");
});

it("returns the existing open report for a duplicate submission and previews that it is open", async () => {
  const again = await receipt(await submit(bobFirst.id, "alice", { expectedMessageVersion: 1, reason: "Different reason" }), 201);
  expect(again.id).toBe(firstReport.id);
  expect(rows()).toHaveLength(1);
  expect(row(firstReport.id).reason).toBe("This was unkind");
  expect(chatReportPreviewSchema.parse(await (await preview(bobFirst.id, "alice")).json()).hasOpenReport).toBe(true);
  expect(chatReportPreviewSchema.parse(await (await preview(bobFirst.id, "carol")).json()).hasOpenReport).toBe(false);
  const carols = await receipt(await submit(bobFirst.id, "carol"));
  expect(carols.id).not.toBe(firstReport.id);
  expect(rows()).toHaveLength(2);
});

it("replays a retried submission by operation key and rejects a different request under the same key", async () => {
  const replay = await receipt(await submit(bobFirst.id, "alice", { expectedMessageVersion: 1, reason: "This was unkind" }, firstReport.key));
  expect(replay.id).toBe(firstReport.id);
  expect(rows()).toHaveLength(2);
  const conflict = await submit(bobFirst.id, "alice", { expectedMessageVersion: 1, reason: "Another" }, firstReport.key);
  expect(conflict.status).toBe(409);
  expect(await code(conflict)).toBe("CREATE_OPERATION_CONFLICT");
  expect((await app.request(base() + `/messages/${bobFirst.id}/reports`, { cookie: cookies.alice, json: { expectedMessageVersion: 1 } })).status).toBe(400);
  expect((await submit(bobFirst.id, "alice", { expectedMessageVersion: 1, reason: "x".repeat(501) })).status).toBe(400);
  expect((await submit(bobFirst.id, "alice", { expectedMessageVersion: 1, extra: true })).status).toBe(400);
});

it("rejects reports on your own message and asks again when the message changed or was removed", async () => {
  const own = await submit(bobFirst.id, "bob");
  expect(own.status).toBe(400);
  expect(await code(own)).toBe("CHAT_REPORT_OWN_MESSAGE");

  const edited = await post("Bob will edit", "bob");
  expect((await put(base() + `/messages/${edited.id}`, cookies.bob, { body: "Bob edited this", expectedVersion: 1, operationKey: randomUUID() }, "PATCH")).status).toBe(200);
  const stale = await submit(edited.id, "alice", { expectedMessageVersion: 1 });
  expect(stale.status).toBe(409);
  expect(await code(stale)).toBe("CHAT_VERSION_CONFLICT");
  expect(await code(await submit(edited.id, "alice", { expectedMessageVersion: 3 }))).toBe("CHAT_VERSION_CONFLICT");
  expect(chatReportPreviewSchema.parse(await (await preview(edited.id, "alice")).json()).messageVersion).toBe(2);
  const current = await receipt(await submit(edited.id, "alice", { expectedMessageVersion: 2 }));
  expect(row(current.id)).toMatchObject({ messageVersion: 2, evidenceText: "Bob edited this" });

  const removed = await post("Bob will remove", "bob");
  expect((await put(base() + `/messages/${removed.id}`, cookies.bob, { expectedVersion: 1, operationKey: randomUUID() }, "DELETE")).status).toBe(200);
  for (const version of [1, 2]) {
    const response = await submit(removed.id, "alice", { expectedMessageVersion: version });
    expect(response.status).toBe(409);
    expect(await code(response)).toBe("CHAT_VERSION_CONFLICT");
  }
  expect((await preview(removed.id, "alice")).status).toBe(409);
  expect(rows().filter((item) => item.messageId === removed.id)).toEqual([]);
});

it("answers a hidden, missing, or other-community message the same way", async () => {
  const hidden = await post("Said before Dave joined", "bob");
  const elsewhere = await post("Said in the other community", "other", {}, otherCommunityId);
  expect((await put(`/api/communities/${communityId}/settings/chat-history`, cookies.owner, { chatHistory: "after-join", expectedChatHistory: "all" }, "PATCH")).status).toBe(200);
  await join(communityId, email("dave"), cookies.dave, names.dave, cookies.owner);
  const visibleLater = await post("Said after Dave joined", "bob");
  const answers = await Promise.all([hidden.id, randomUUID(), elsewhere.id].map(async (id) => {
    const response = await submit(id, "dave");
    const body: unknown = await response.json();
    return { status: response.status, body };
  }));
  expect(answers[0]).toEqual({ status: 404, body: { code: "CHAT_MESSAGE_NOT_FOUND" } });
  expect(answers[1]).toEqual(answers[0]);
  expect(answers[2]).toEqual(answers[0]);
  expect((await preview(hidden.id, "dave")).status).toBe(404);
  expect((await preview(elsewhere.id, "dave")).status).toBe(404);
  // The same message is reportable by someone who can read it, and so is a message after the boundary.
  await receipt(await submit(hidden.id, "alice"));
  await receipt(await submit(visibleLater.id, "dave"));
  expect(await code(await submit(bobFirst.id, "other"))).toBe("COMMUNITY_NOT_FOUND");
  expect(rows().filter((item) => item.reporterId === member("dave").id)).toHaveLength(1);
});

it("notes the title of a shared Meetup in the evidence", async () => {
  const meetup = meetupWriteResultSchema.parse(await (await app.request(`/api/communities/${communityId}/meetups`, {
    cookie: cookies.bob, headers: { "idempotency-key": randomUUID() }, json: schedule,
  })).json());
  const shared = await post("", "bob", { meetupId: meetup.id });
  const made = await receipt(await submit(shared.id, "alice"));
  expect(row(made.id)).toMatchObject({ evidenceText: null, attachmentKind: "meetup", attachmentTitle: "Report coffee" });
});

it("shows reporters only the status of their own reports", async () => {
  const mine = chatReportMineSchema.parse(await (await get(reportsPath("/mine"), cookies.alice)).json());
  expect(mine.items.length).toBeGreaterThan(0);
  expect(mine.items.map((item) => item.id)).toContain(firstReport.id);
  expect(mine.items.every((item) => rows().find((stored) => stored.id === item.id)?.reporterId === member("alice").id)).toBe(true);
  const times = mine.items.map((item) => Date.parse(item.submittedAt));
  expect(times).toEqual([...times].sort((left, right) => right - left));
  expect(Object.keys(mine.items[0] ?? {}).sort()).toEqual(["expiresAt", "feed", "id", "messageId", "status", "submittedAt"]);
  expect(chatReportMineSchema.parse(await (await get(reportsPath("/mine"), cookies.erin)).json()).items).toEqual([]);
  expect((await get(reportsPath("/mine"), cookies.other)).status).toBe(404);
});

it("lets the current owner read the review list, detail, and open count, newest first and bounded", async () => {
  const all = await list("owner");
  const stored = rows();
  expect(all.items).toHaveLength(stored.length);
  expect(all.nextCursor).toBeNull();
  expect(await summary("owner")).toEqual({ open: stored.length });
  const first = all.items.find((item) => item.id === firstReport.id);
  expect(first).toMatchObject({
    feed: "community", messageId: bobFirst.id, messageVersion: 1, version: 1, status: "open", outcome: null, expired: false,
    reporterDisplayName: "Alice", reportedDisplayName: "Bob", reason: "This was unkind", evidence: { text: "Bob first words", attachment: null },
  });
  const times = all.items.map((item) => Date.parse(item.submittedAt));
  expect(times).toEqual([...times].sort((left, right) => right - left));
  const firstPage = await list("owner", "?limit=2");
  expect(firstPage.items).toHaveLength(2);
  expect(firstPage.nextCursor).not.toBeNull();
  const secondPage = await list("owner", `?limit=2&cursor=${firstPage.nextCursor}`);
  expect([...firstPage.items, ...secondPage.items].slice(0, 4).map((item) => item.id)).toEqual(all.items.slice(0, 4).map((item) => item.id));
  expect((await get(reportsPath("?cursor=garbage"), cookies.owner)).status).toBe(400);
  const detail = chatReportDetailSchema.parse(await (await get(reportsPath(`/${firstReport.id}`), cookies.owner)).json());
  expect(detail).toMatchObject({ id: firstReport.id, liveMessage: { feed: "community", messageId: bobFirst.id, state: "available" }, evidence: { text: "Bob first words" } });
  expect(await code(await get(reportsPath(`/${randomUUID()}`), cookies.owner))).toBe("CHAT_REPORT_NOT_FOUND");
});

it("denies non-owners and other communities the review endpoints", async () => {
  for (const name of ["alice", "bob", "erin"] as const) {
    for (const path of ["", "/summary", `/${firstReport.id}`]) {
      const response = await get(reportsPath(path), cookies[name]);
      expect(response.status).toBe(404);
      expect(await code(response)).toBe("COMMUNITY_NOT_FOUND");
    }
    const resolved = await resolve(firstReport.id, name, { outcome: "no-action", expectedVersion: 1 });
    expect(resolved.status).toBe(404);
  }
  // The same login owns one community and is only a member of the other.
  for (const path of ["", "/summary", `/${firstReport.id}`]) expect((await get(reportsPath(path, otherCommunityId), cookies.owner)).status).toBe(404);
  expect((await get(reportsPath(`/${firstReport.id}`, otherCommunityId), cookies.other)).status).toBe(404);
  expect(await code(await get(reportsPath(`/${firstReport.id}`, otherCommunityId), cookies.other))).toBe("CHAT_REPORT_NOT_FOUND");
  expect((await resolve(firstReport.id, "other", { outcome: "no-action", expectedVersion: 1 }, randomUUID(), otherCommunityId)).status).toBe(404);
  expect(await list("other", "", otherCommunityId)).toEqual({ items: [], nextCursor: null });
  expect(await summary("other", otherCommunityId)).toEqual({ open: 0 });
  expect((await get(reportsPath(), cookies.second)).status).toBe(404);
});

it("hides a report about an owner from that owner while a co-owner reviews it", async () => {
  setRole("second", "owner");
  const secondMessage = await post("Second owner speaks", "second");
  const against = await receipt(await submit(secondMessage.id, "carol", { expectedMessageVersion: 1, reason: "About an owner" }));
  expect(chatReportPreviewSchema.parse(await (await preview(secondMessage.id, "carol")).json()).audience).toBe("owners");
  // The first owner is no longer the only owner, so a report about them also goes to the co-owner.
  expect(chatReportPreviewSchema.parse(await (await preview(ownerMessage.id, "alice")).json()).audience).toBe("owners");
  const forOwner = await list("owner");
  expect(forOwner.items.map((item) => item.id)).toContain(against.id);
  expect((await list("second")).items.map((item) => item.id)).not.toContain(against.id);
  expect((await summary("second")).open).toBe((await summary("owner")).open - 1);
  const hidden = await get(reportsPath(`/${against.id}`), cookies.second);
  expect(hidden.status).toBe(404);
  const unknown = await get(reportsPath(`/${randomUUID()}`), cookies.second);
  expect(await hidden.json()).toEqual(await unknown.json());
  expect((await resolve(against.id, "second", { outcome: "no-action", expectedVersion: 1 })).status).toBe(404);
  expect(row(against.id).status).toBe("open");
  expect(chatReportDetailSchema.parse(await (await get(reportsPath(`/${against.id}`), cookies.owner)).json()).reportedDisplayName).toBe("Second");
  // Reports about the first owner are hidden from them alone.
  const aboutOwner = await receipt(await submit(ownerMessage.id, "alice", { expectedMessageVersion: 1 }));
  expect((await list("owner")).items.map((item) => item.id)).not.toContain(aboutOwner.id);
  expect((await get(reportsPath(`/${aboutOwner.id}`), cookies.owner)).status).toBe(404);
  expect((await list("second")).items.map((item) => item.id)).toContain(aboutOwner.id);
  expect(chatReportMineSchema.parse(await (await get(reportsPath("/mine"), cookies.carol)).json()).items.map((item) => item.id)).toContain(against.id);
});

it("follows the current role: a former owner loses access and a new owner gains it", async () => {
  const before = (await list("owner", "?limit=50")).items.map((item) => item.id).sort();
  setRole("second", "member");
  for (const path of ["", "/summary", `/${firstReport.id}`]) expect((await get(reportsPath(path), cookies.second)).status).toBe(404);
  expect((await list("owner", "?limit=50")).items.map((item) => item.id).sort()).toEqual(before);
  // A new owner reads every unexpired report except any about themselves.
  expect((await get(reportsPath(), cookies.alice)).status).toBe(404);
  setRole("alice", "owner");
  const promoted = (await list("alice", "?limit=50")).items.map((item) => item.id).sort();
  expect(promoted).toEqual(rows().filter((item) => item.reportedId !== member("alice").id).map((item) => item.id).sort());
  expect((await list("alice", "?limit=50")).items.find((item) => item.id === firstReport.id)?.evidence?.text).toBe("Bob first words");
  setRole("alice", "member");
  expect((await get(reportsPath(), cookies.alice)).status).toBe(404);
  setRole("second", "owner");
});

it("keeps evidence when the author or an owner removes the live message", async () => {
  const author = await post("Remove me myself", "frank");
  const byAuthor = await receipt(await submit(author.id, "erin"));
  expect((await put(base() + `/messages/${author.id}`, cookies.frank, { expectedVersion: 1, operationKey: randomUUID() }, "DELETE")).status).toBe(200);
  const byOwner = await post("Owner removes this", "frank");
  const ownerReport = await receipt(await submit(byOwner.id, "erin"));
  expect((await put(base() + `/messages/${byOwner.id}`, cookies.owner, { expectedVersion: 1, operationKey: randomUUID(), reason: "Off topic" }, "DELETE")).status).toBe(200);
  for (const [report, text] of [[byAuthor, "Remove me myself"], [ownerReport, "Owner removes this"]] as const) {
    const detail = chatReportDetailSchema.parse(await (await get(reportsPath(`/${report.id}`), cookies.owner)).json());
    expect(detail.evidence?.text).toBe(text);
    expect(detail.liveMessage?.state).toBe("removed");
  }
  const page = chatPageSchema.parse(await (await get(base() + "/messages", cookies.erin)).json());
  expect(page.items.find((item) => item.id === author.id)).toMatchObject({ removed: true, body: null });
  expect(chatSearchPageSchema.parse(await (await get(`/api/communities/${communityId}/chat/search?q=${encodeURIComponent("Remove me")}`, cookies.owner)).json()).items).toEqual([]);
});

it("withholds evidence and reason from every reviewer once the report expires and purges them from storage", async () => {
  const target = await post("Soon to expire", "frank");
  const made = await receipt(await submit(target.id, "erin", { expectedMessageVersion: 1, reason: "Will expire" }));
  const stored = row(made.id);
  expect(stored.evidenceText).toBe("Soon to expire");
  // Expiry takes effect at the stored instant itself.
  app.db.update(chatMessageReport).set({ expiresAt: new Date() }).where(eq(chatMessageReport.id, made.id)).run();
  const expired = (await list("owner")).items.find((item) => item.id === made.id);
  expect(expired).toMatchObject({ expired: true, evidence: null, reason: null, status: "open", feed: "community", messageId: target.id });
  const detail = chatReportDetailSchema.parse(await (await get(reportsPath(`/${made.id}`), cookies.owner)).json());
  expect(detail).toMatchObject({ expired: true, evidence: null, reason: null });
  expect(JSON.stringify(detail)).not.toContain("Soon to expire");
  const purged = row(made.id);
  expect(purged).toMatchObject({ evidenceText: null, reason: null, attachmentKind: null, attachmentTitle: null, note: null });
  expect(purged).toMatchObject({ communityId, feed: "community", messageId: target.id, reporterId: member("erin").id, reportedId: member("frank").id, status: "open" });
  expect((await summary("owner")).open).toBe(rows().filter((item) => item.status === "open" && item.expiresAt.getTime() > Date.now() && item.reportedId !== member("owner").id).length);
  // An unexpired report next to it is untouched.
  expect(row(firstReport.id).evidenceText).toBe("Bob first words");
});

it("purges expired evidence at startup, before the app serves requests", async () => {
  const target = await post("Expired across a restore", "frank");
  const made = await receipt(await submit(target.id, "erin", { expectedMessageVersion: 1, reason: "Restored" }));
  app.db.update(chatMessageReport).set({ expiresAt: new Date(Date.now() - day) }).where(eq(chatMessageReport.id, made.id)).run();
  expect(row(made.id).evidenceText).toBe("Expired across a restore");
  await app.restart();
  expect(row(made.id)).toMatchObject({ evidenceText: null, reason: null });
  expect(row(firstReport.id).evidenceText).toBe("Bob first words");
});

it("resolves a report once, idempotently, without removing the message or changing anyone's access", async () => {
  const target = await post("To be resolved", "frank");
  const made = await receipt(await submit(target.id, "erin", { expectedMessageVersion: 1, reason: "Resolve me" }));
  const key = randomUUID();
  const body = { outcome: "no-action", note: "  Reviewed, fine  ", expectedVersion: 1 };
  const resolvedResponse = await resolve(made.id, "owner", body, key);
  expect(resolvedResponse.status).toBe(200);
  const done = chatReportDetailSchema.parse(await resolvedResponse.json());
  expect(done).toMatchObject({ status: "resolved", outcome: "no-action", version: 2, note: "Reviewed, fine", evidence: { text: "To be resolved" } });
  expect(row(made.id)).toMatchObject({ resolverId: member("owner").id, status: "resolved", resolvedByStaffId: null });
  expect(row(made.id).resolvedAt).toBeInstanceOf(Date);
  // A lost response is retried with the same key and body.
  const replay = chatReportDetailSchema.parse(await (await resolve(made.id, "owner", body, key)).json());
  expect(replay).toEqual(done);
  const conflict = await resolve(made.id, "owner", { ...body, outcome: "member-action" }, key);
  expect(conflict.status).toBe(409);
  expect(await code(conflict)).toBe("MUTATION_OPERATION_CONFLICT");
  // A different request against a resolved report is stale.
  const stale = await resolve(made.id, "owner", body, randomUUID());
  expect(stale.status).toBe(409);
  expect(await code(stale)).toBe("CHAT_REPORT_VERSION_CONFLICT");
  expect(row(made.id).version).toBe(2);
  // Nothing else changed: the message is still there and the author still has access.
  expect(chatPageSchema.parse(await (await get(base() + "/messages", cookies.frank)).json()).items.find((item) => item.id === target.id)?.removed).toBe(false);
  expect(member("frank").status).toBe("active");
  // The reporter sees only that it is resolved, can report the message again, and a retry of the original submission is still safe.
  const mine = chatReportMineSchema.parse(await (await get(reportsPath("/mine"), cookies.erin)).json());
  expect(mine.items.find((item) => item.id === made.id)?.status).toBe("resolved");
  const allRows = rows().length;
  expect((await receipt(await submit(target.id, "erin", { expectedMessageVersion: 1, reason: "Resolve me" }, rows().find((item) => item.id === made.id)?.operationKey ?? ""))).id).toBe(made.id);
  expect(rows()).toHaveLength(allRows);
  expect((await receipt(await submit(target.id, "erin"))).id).not.toBe(made.id);
});

it("accepts each community outcome, rejects others, and refuses a stale version", async () => {
  for (const outcome of ["message-removed", "member-action"] as const) {
    const target = await post("Outcome " + outcome, "frank");
    const made = await receipt(await submit(target.id, "carol"));
    expect((await resolve(made.id, "owner", { outcome, expectedVersion: 5 })).status).toBe(409);
    expect(chatReportDetailSchema.parse(await (await resolve(made.id, "owner", { outcome, expectedVersion: 1 })).json())).toMatchObject({ outcome, note: null, status: "resolved" });
  }
  const target = await post("Wrong outcome", "frank");
  const made = await receipt(await submit(target.id, "carol"));
  for (const json of [{ outcome: "community-suspended", expectedVersion: 1 }, { outcome: "no-action" }, { outcome: "no-action", expectedVersion: 1, note: "x".repeat(501) }]) {
    expect((await resolve(made.id, "owner", json)).status).toBe(400);
  }
  expect((await app.request(reportsPath(`/${made.id}/resolve`), { cookie: cookies.owner, json: { outcome: "no-action", expectedVersion: 1 } })).status).toBe(400);
  expect(row(made.id).status).toBe("open");
});

it("limits each reporter to ten reports per community in any rolling day", async () => {
  const targets: ChatMessage[] = [];
  for (let index = 0; index <= chatReportDailyLimit; index += 1) targets.push(await post("Limit " + index, "frank"));
  const existing = rows().filter((item) => item.reporterId === member("erin").id).length;
  const allowed = chatReportDailyLimit - existing;
  for (const target of targets.slice(0, allowed)) await receipt(await submit(target.id, "erin"));
  const over = targets[allowed];
  if (!over) throw new Error("Missing target");
  const limited = await submit(over.id, "erin");
  expect(limited.status).toBe(429);
  expect(await code(limited)).toBe("CHAT_REPORT_RATE_LIMITED");
  expect(rows().filter((item) => item.reporterId === member("erin").id)).toHaveLength(chatReportDailyLimit);
  // A repeat of an open report is not a new report, and another reporter has their own allowance.
  const first = targets[0];
  if (!first) throw new Error("Missing target");
  expect((await submit(first.id, "erin")).status).toBe(201);
  await receipt(await submit(over.id, "carol"));
  // The window rolls: once the oldest reports are more than a day old, new ones are allowed again.
  const ids = rows().filter((item) => item.reporterId === member("erin").id).map((item) => item.id);
  app.db.update(chatMessageReport).set({ submittedAt: new Date(Date.now() - day - 1000) }).where(inArray(chatMessageReport.id, ids)).run();
  await receipt(await submit(over.id, "erin"));
});
