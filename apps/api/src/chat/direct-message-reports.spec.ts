import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { chatMessageSchema } from "../../../../libs/contracts/src/chat.js";
import {
  chatReportDailyLimit, chatReportDetailSchema, chatReportListSchema, chatReportMineSchema, chatReportPreviewSchema, chatReportReceiptSchema,
  chatReportSummarySchema, staffChatReportItemSchema, staffChatReportListSchema,
} from "../../../../libs/contracts/src/chat-report.js";
import { directMessageReport } from "#direct-messages/api";
import { staffAccessLog } from "../db/schema.js";
import { openDirectFixture } from "../testing/direct-messages.js";
import { membership } from "#platform/api/schema";
import type { DirectFixture, DirectName } from "../testing/direct-messages.js";

let f: DirectFixture;

beforeAll(async () => { f = await openDirectFixture("dm-reports"); });
afterAll(async () => f?.close());

const path = (conversationId: string, suffix: string) => f.base() + `/${conversationId}${suffix}`;
const get = (name: DirectName, url: string) => f.app.request(url, { cookie: f.cookies[name] });
const reports = (suffix = "") => `/api/communities/${f.communityId}/chat/reports${suffix}`;
const preview = (name: DirectName, conversationId: string, messageId: string) => get(name, path(conversationId, `/messages/${messageId}/report-preview`));
const submit = (name: DirectName, conversationId: string, messageId: string, json: object = { expectedMessageVersion: 1 }, key: string = randomUUID()) =>
  f.app.request(path(conversationId, `/messages/${messageId}/reports`), { cookie: f.cookies[name], headers: { "idempotency-key": key }, json });
const receipt = async (response: Response, status = 201) => {
  expect(response.status).toBe(status);
  return chatReportReceiptSchema.parse(await response.json());
};
const ownerList = async (name: DirectName) => {
  const response = await get(name, reports());
  expect(response.status).toBe(200);
  return chatReportListSchema.parse(await response.json());
};
const resolve = (name: DirectName, reportId: string, json: object) =>
  f.app.request(reports(`/${reportId}/resolve`), { cookie: f.cookies[name], headers: { "idempotency-key": randomUUID() }, json });
const setRole = (name: DirectName, role: "owner" | "member") => f.app.db.update(membership).set({ role }).where(eq(membership.id, f.member(name).id)).run();

it("reports the other participant's message with the shared rules and gives reviewers that message's text only", async () => {
  const id = await f.between("alice", "bob");
  const before = await f.message(await f.send("bob", id, "Context reviewers must not see"));
  const target = await f.message(await f.send("bob", id, "Reported words"));
  const own = await f.message(await f.send("alice", id, "Alice's own words"));
  const ownPreview = await preview("alice", id, own.id);
  expect([ownPreview.status, await f.code(ownPreview)]).toEqual([400, "CHAT_REPORT_OWN_MESSAGE"]);
  expect(chatReportPreviewSchema.parse(await (await preview("alice", id, target.id)).json()))
    .toEqual({ audience: "owners", messageVersion: 1, hasOpenReport: false, evidenceDays: 30, backupDays: 30 });
  const elsewhere = await f.message(await f.send("carol", await f.between("carol", "alice"), "In another conversation"));
  const foreign = await preview("alice", id, elsewhere.id);
  expect([foreign.status, await f.code(foreign)]).toEqual([404, "DIRECT_MESSAGE_NOT_FOUND"]);
  expect((await f.app.request(path(id, `/messages/${target.id}`), {
    cookie: f.cookies.bob, method: "PATCH", json: { body: "Reported words, edited", expectedVersion: 1, operationKey: randomUUID() },
  })).status).toBe(200);
  const stale = await submit("alice", id, target.id);
  expect([stale.status, await f.code(stale)]).toEqual([409, "CHAT_VERSION_CONFLICT"]);
  const key = randomUUID();
  const sent = await receipt(await submit("alice", id, target.id, { expectedMessageVersion: 2, reason: "Rude" }, key));
  expect(sent).toMatchObject({ feed: "direct", messageId: target.id, status: "open" });
  expect(await receipt(await submit("alice", id, target.id, { expectedMessageVersion: 2, reason: "Rude" }, key))).toEqual(sent);
  const changed = await submit("alice", id, target.id, { expectedMessageVersion: 2, reason: "Different" }, key);
  expect([changed.status, await f.code(changed)]).toEqual([409, "CREATE_OPERATION_CONFLICT"]);
  expect((await receipt(await submit("alice", id, target.id, { expectedMessageVersion: 2 }))).id).toBe(sent.id);
  expect(chatReportPreviewSchema.parse(await (await preview("alice", id, target.id)).json()).hasOpenReport).toBe(true);
  const mine = chatReportMineSchema.parse(await (await get("alice", reports("/mine"))).json());
  expect(mine.items).toContainEqual(sent);
  // Removing the message later does not change the submitted evidence.
  expect((await f.app.request(path(id, `/messages/${target.id}`), {
    cookie: f.cookies.bob, method: "DELETE", json: { expectedVersion: 2, operationKey: randomUUID() },
  })).status).toBe(200);
  const listText = await (await get("owner", reports())).text();
  const item = chatReportListSchema.parse(JSON.parse(listText)).items.find((entry) => entry.id === sent.id);
  expect(item).toMatchObject({
    feed: "direct", messageId: target.id, messageVersion: 2, reporterDisplayName: "Alice", reportedDisplayName: "Bob", reason: "Rude",
    evidence: { text: "Reported words, edited", attachment: null },
  });
  const detailText = await (await get("owner", reports(`/${sent.id}`))).text();
  const detail = chatReportDetailSchema.parse(JSON.parse(detailText));
  expect(detail.liveMessage).toBeNull();
  expect(detail.evidence?.text).toBe("Reported words, edited");
  for (const text of [listText, detailText]) {
    expect(text).not.toContain(id);
    expect(text).not.toContain(before.body ?? "missing");
    expect(text).not.toContain(own.body ?? "missing");
    expect(text).not.toContain("conversation");
  }
  expect(chatReportSummarySchema.parse(await (await get("owner", reports("/summary"))).json()).open).toBeGreaterThanOrEqual(1);
  const removedOutcome = await resolve("owner", sent.id, { outcome: "message-removed", expectedVersion: 1 });
  expect([removedOutcome.status, await f.code(removedOutcome)]).toEqual([400, "INVALID_INPUT"]);
  const resolved = await resolve("owner", sent.id, { outcome: "member-action", note: "Spoke to Bob", expectedVersion: 1 });
  expect(resolved.status).toBe(200);
  expect(chatReportDetailSchema.parse(await resolved.json())).toMatchObject({ status: "resolved", outcome: "member-action", liveMessage: null });
  // The shared-feed rules still apply to shared-feed reports.
  const shared = await f.app.request(`/api/communities/${f.communityId}/chat/community/messages`, {
    cookie: f.cookies.bob, headers: { "idempotency-key": randomUUID() }, json: { body: "A shared message" },
  });
  const sharedMessage = chatMessageSchema.parse(await shared.json());
  const sharedReport = await receipt(await f.app.request(`/api/communities/${f.communityId}/chat/community/messages/${sharedMessage.id}/reports`, {
    cookie: f.cookies.alice, headers: { "idempotency-key": randomUUID() }, json: { expectedMessageVersion: 1 },
  }));
  const sharedDetail = chatReportDetailSchema.parse(await (await get("owner", reports(`/${sharedReport.id}`))).json());
  expect(sharedDetail.liveMessage).toEqual({ feed: "community", messageId: sharedMessage.id, state: "available" });
  // Reviewers see both kinds in one list, newest first.
  const both = (await ownerList("owner")).items.map((entry) => entry.id);
  expect(both.indexOf(sharedReport.id)).toBeLessThan(both.indexOf(sent.id));
  const page = chatReportListSchema.parse(await (await get("owner", reports("?limit=1"))).json());
  expect(page.items.map((entry) => entry.id)).toEqual([sharedReport.id]);
  const next = chatReportListSchema.parse(await (await get("owner", reports(`?limit=1&cursor=${page.nextCursor ?? ""}`))).json());
  expect(next.items.map((entry) => entry.id)).toEqual([sent.id]);
});

it("shares one daily limit and one set of operation keys across shared-feed and direct-message reports", async () => {
  const id = await f.between("carol", "dave");
  const direct = await f.message(await f.send("dave", id, "Direct to report"));
  const sharedIds: string[] = [];
  for (let index = 0; index < chatReportDailyLimit; index += 1) {
    const response = await f.app.request(`/api/communities/${f.communityId}/chat/community/messages`, {
      cookie: f.cookies.dave, headers: { "idempotency-key": randomUUID() }, json: { body: `Shared ${index}` },
    });
    sharedIds.push(chatMessageSchema.parse(await response.json()).id);
  }
  const reportShared = (messageId: string, key: string = randomUUID()) => f.app.request(`/api/communities/${f.communityId}/chat/community/messages/${messageId}/reports`, {
    cookie: f.cookies.carol, headers: { "idempotency-key": key }, json: { expectedMessageVersion: 1 },
  });
  const key = randomUUID();
  const [first, ...rest] = sharedIds;
  if (!first) throw new Error("Missing shared message");
  await receipt(await reportShared(first, key));
  const reused = await submit("carol", id, direct.id, { expectedMessageVersion: 1 }, key);
  expect([reused.status, await f.code(reused)]).toEqual([409, "CREATE_OPERATION_CONFLICT"]);
  const directKey = randomUUID();
  const directReport = await receipt(await submit("carol", id, direct.id, { expectedMessageVersion: 1 }, directKey));
  const reusedShared = await reportShared(rest[0] ?? "", directKey);
  expect([reusedShared.status, await f.code(reusedShared)]).toEqual([409, "CREATE_OPERATION_CONFLICT"]);
  for (const messageId of rest.slice(0, chatReportDailyLimit - 2)) await receipt(await reportShared(messageId));
  const last = rest.at(-1);
  if (!last) throw new Error("Missing last message");
  const limited = await reportShared(last);
  expect([limited.status, await f.code(limited)]).toEqual([429, "CHAT_REPORT_RATE_LIMITED"]);
  const another = await f.message(await f.send("dave", id, "Another direct"));
  const limitedDirect = await submit("carol", id, another.id);
  expect([limitedDirect.status, await f.code(limitedDirect)]).toEqual([429, "CHAT_REPORT_RATE_LIMITED"]);
  const mine = chatReportMineSchema.parse(await (await get("carol", reports("/mine"))).json());
  expect(mine.items.filter((entry) => entry.feed === "direct").map((entry) => entry.id)).toEqual([directReport.id]);
  expect(mine.items).toHaveLength(chatReportDailyLimit);
});

it("hides a report from the owner it concerns and sends a report about the only owner to staff for good", async () => {
  setRole("alice", "owner");
  try {
    const coOwner = await f.between("bob", "alice");
    const fromAlice = await f.message(await f.send("alice", coOwner, "Co-owner words"));
    const aboutAlice = await receipt(await submit("bob", coOwner, fromAlice.id));
    expect((await ownerList("owner")).items.map((entry) => entry.id)).toContain(aboutAlice.id);
    expect((await ownerList("alice")).items.map((entry) => entry.id)).not.toContain(aboutAlice.id);
    const hidden = await get("alice", reports(`/${aboutAlice.id}`));
    expect([hidden.status, await f.code(hidden)]).toEqual([404, "CHAT_REPORT_NOT_FOUND"]);
  } finally { setRole("alice", "member"); }
  const soleOwner = await f.between("dave", "owner");
  const fromOwner = await f.message(await f.send("owner", soleOwner, "Sole owner words"));
  expect(chatReportPreviewSchema.parse(await (await preview("dave", soleOwner, fromOwner.id)).json()).audience).toBe("staff");
  const toStaff = await receipt(await submit("dave", soleOwner, fromOwner.id));
  expect((await ownerList("owner")).items.map((entry) => entry.id)).not.toContain(toStaff.id);
  setRole("alice", "owner");
  try {
    expect((await ownerList("alice")).items.map((entry) => entry.id)).not.toContain(toStaff.id);
    const staffText = await (await get("staff", "/api/staff/chat-reports")).text();
    const staffItem = staffChatReportListSchema.parse(JSON.parse(staffText)).items.find((entry) => entry.id === toStaff.id);
    expect(staffItem).toMatchObject({ feed: "direct", evidence: { text: "Sole owner words", attachment: null }, communityName: "Direct community" });
    expect(staffText).not.toContain(soleOwner);
    const staffDetail = await get("staff", `/api/staff/chat-reports/${toStaff.id}`);
    expect(staffChatReportItemSchema.parse(await staffDetail.json()).feed).toBe("direct");
    expect(f.app.db.select().from(staffAccessLog).where(eq(staffAccessLog.directReportId, toStaff.id)).all().map((row) => [row.action, row.reportId]))
      .toEqual([["view", null]]);
    const resolved = await f.app.request(`/api/staff/chat-reports/${toStaff.id}/resolve`, {
      cookie: f.cookies.staff, headers: { "idempotency-key": randomUUID() }, json: { outcome: "no-action", expectedVersion: 1 },
    });
    expect(resolved.status).toBe(200);
    expect(staffChatReportItemSchema.parse(await resolved.json())).toMatchObject({ status: "resolved", outcome: "no-action" });
  } finally { setRole("alice", "member"); }
  // Staff see nothing of the conversation itself.
  expect((await get("staff", f.base() + `/${soleOwner}`)).status).toBe(404);
});

it("expires direct-message report evidence after 30 days and purges it", async () => {
  const id = await f.between("dave", "bob");
  const message = await f.message(await f.send("bob", id, "Will expire"));
  const sent = await receipt(await submit("dave", id, message.id, { expectedMessageVersion: 1, reason: "Expire me" }));
  expect(new Date(sent.expiresAt).getTime() - new Date(sent.submittedAt).getTime()).toBe(30 * 86_400_000);
  f.app.db.update(directMessageReport).set({ expiresAt: new Date(Date.now() - 1_000) }).where(eq(directMessageReport.id, sent.id)).run();
  const item = (await ownerList("owner")).items.find((entry) => entry.id === sent.id);
  expect(item).toMatchObject({ expired: true, evidence: null, reason: null });
  const row = f.app.db.select().from(directMessageReport).where(eq(directMessageReport.id, sent.id)).get();
  expect(row).toMatchObject({ evidenceText: null, reason: null, reporterId: f.member("dave").id, reportedId: f.member("bob").id, messageId: message.id });
});

it("refuses a report about the only owner when no staff are configured", async () => {
  const lone = await openDirectFixture("dm-reports-nostaff", { staff: false });
  try {
    const id = await lone.between("alice", "owner");
    const message = await lone.message(await lone.send("owner", id, "Nobody reviews this"));
    const shown = chatReportPreviewSchema.parse(await (await lone.app.request(lone.base() + `/${id}/messages/${message.id}/report-preview`, { cookie: lone.cookies.alice })).json());
    expect(shown.audience).toBe("unavailable");
    const refused = await lone.app.request(lone.base() + `/${id}/messages/${message.id}/reports`, {
      cookie: lone.cookies.alice, headers: { "idempotency-key": randomUUID() }, json: { expectedMessageVersion: 1 },
    });
    expect([refused.status, await lone.code(refused)]).toEqual([409, "CHAT_REPORT_NO_REVIEWER"]);
  } finally { await lone.close(); }
}, 30_000);
