import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { and, asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { chatMessageSchema } from "../../../../libs/contracts/src/chat.js";
import type { ChatMessage } from "../../../../libs/contracts/src/chat.js";
import { chatReportListSchema, chatReportMineSchema, chatReportPreviewSchema, chatReportReceiptSchema, chatReportSummarySchema, staffChatReportItemSchema, staffChatReportListSchema, staffSessionSchema } from "#chat/contracts";
import { communitySchema } from "../../../../libs/contracts/src/community.js";
import { readConfig } from "../config.js";
import { chatMessageReport, staffAccessLog } from "../db/schema.js";
import { openTestApp } from "../testing/test-app.js";
import { membership, user } from "#platform/api/schema";
import type { TestApp } from "../testing/test-app.js";
import { mailedLink } from "#platform/api-testing";

const names = ["soleOwner", "reporter", "member", "staff", "nobody", "soleOwnerTwo", "reporterTwo", "coOwner"] as const;
type Name = typeof names[number];
const email = (name: Name) => `staff-spec-${name.toLowerCase()}@example.test`;
let app: TestApp;
let cookies: Record<Name, string>;
let communityId: string;
let secondCommunityId: string;
let ownerReport: string;
let ownerMessage: ChatMessage;

const get = (path: string, name: Name) => app.request(path, { cookie: cookies[name] });
const base = (id = communityId) => `/api/communities/${id}/chat/community`;
const code = async (response: Response) => z.looseObject({ code: z.string().optional() }).parse(await response.json()).code;

async function createCommunity(name: string, cookie: string) {
  const response = await app.request("/api/communities", {
    cookie, headers: { "idempotency-key": randomUUID() },
    json: { name, purpose: "Talk together", guidelines: "Be kind.", theme: "grove", displayName: "Owner" },
  });
  expect(response.status).toBe(201);
  return communitySchema.parse(await response.json()).id;
}

async function addMember(id: string, address: string, cookie: string, displayName: string, inviter: string) {
  expect((await app.request(`/api/communities/${id}/invitations`, { cookie: inviter, json: { email: address } })).status).toBe(201);
  const mail = app.inbox.messages.findLast((item) => item.to === address);
  const token = mail ? mailedLink(mail.text).pathname.split("/").at(-1) : undefined;
  if (!token) throw new Error("Missing invitation token");
  expect((await app.request(`/api/invitations/${token}/accept`, { cookie, json: { displayName, guidelinesAccepted: true, guidelines: "Be kind." } })).status).toBe(201);
}

function membershipOf(name: Name, id = communityId) {
  const account = app.db.select().from(user).where(eq(user.email, email(name))).get();
  const row = account ? app.db.select().from(membership).where(and(eq(membership.communityId, id), eq(membership.accountId, account.id))).get() : undefined;
  if (!row) throw new Error("Missing membership for " + name);
  return row;
}
const accountId = (name: Name) => {
  const account = app.db.select().from(user).where(eq(user.email, email(name))).get();
  if (!account) throw new Error("Missing account " + name);
  return account.id;
};

async function post(body: string, name: Name, id = communityId): Promise<ChatMessage> {
  const response = await app.request(base(id) + "/messages", { cookie: cookies[name], headers: { "idempotency-key": randomUUID() }, json: { body } });
  expect(response.status).toBe(201);
  return chatMessageSchema.parse(await response.json());
}
const submit = (messageId: string, name: Name, json: object = { expectedMessageVersion: 1 }, id = communityId) =>
  app.request(base(id) + `/messages/${messageId}/reports`, { cookie: cookies[name], headers: { "idempotency-key": randomUUID() }, json });
const resolve = (reportId: string, name: Name, json: object, key: string = randomUUID()) =>
  app.request(`/api/staff/chat-reports/${reportId}/resolve`, { cookie: cookies[name], headers: { "idempotency-key": key }, json });
const staffList = async (name: Name = "staff", query = "") => {
  const response = await get("/api/staff/chat-reports" + query, name);
  expect(response.status).toBe(200);
  return staffChatReportListSchema.parse(await response.json());
};
const log = () => app.db.select().from(staffAccessLog).orderBy(asc(staffAccessLog.createdAt), asc(staffAccessLog.id)).all();
const stored = (id: string) => {
  const found = app.db.select().from(chatMessageReport).where(eq(chatMessageReport.id, id)).get();
  if (!found) throw new Error("Missing report");
  return found;
};

beforeAll(async () => {
  app = await openTestApp({ staffEmails: [email("staff")] });
  for (const name of names) await app.register(email(name));
  cookies = { soleOwner: "", reporter: "", member: "", staff: "", nobody: "", soleOwnerTwo: "", reporterTwo: "", coOwner: "" };
  for (const name of names) cookies[name] = await app.signIn(email(name));
  communityId = await createCommunity("Staff reports community", cookies.soleOwner);
  secondCommunityId = await createCommunity("Second reports community", cookies.soleOwnerTwo);
  await addMember(communityId, email("reporter"), cookies.reporter, "Reporter", cookies.soleOwner);
  await addMember(communityId, email("member"), cookies.member, "Bystander", cookies.soleOwner);
  await addMember(communityId, email("coOwner"), cookies.coOwner, "Co-owner", cookies.soleOwner);
  await addMember(secondCommunityId, email("reporterTwo"), cookies.reporterTwo, "Reporter Two", cookies.soleOwnerTwo);
});

afterAll(async () => app?.close());

describe("staff configuration", () => {
  let scratch: string;
  beforeAll(() => { scratch = mkdtempSync(join(tmpdir(), "folkstead-staff-config-")); });
  afterAll(() => { rmSync(scratch, { recursive: true, force: true }); });
  const read = (staff?: string) => readConfig({ FOLKSTEAD_DATA_DIR: join(scratch, "data"), ...(staff === undefined ? {} : { FOLKSTEAD_STAFF_EMAILS: staff }) }).config.staffEmails;

  it("defaults to no staff and normalizes the list", () => {
    expect(read()).toEqual([]);
    expect(read("  ")).toEqual([]);
    expect(read(" Staff@Example.test , staff@example.test,second@example.test ")).toEqual(["staff@example.test", "second@example.test"]);
  });

  it.each(["not-an-email", "staff@example.test,", "a@example.test;b@example.test"])("rejects %s", (value) => {
    expect(() => read(value)).toThrow("FOLKSTEAD_STAFF_EMAILS");
  });
});

it("names platform staff as the audience for a report about the only owner", async () => {
  ownerMessage = await post("The only owner speaks", "soleOwner");
  const response = await get(base() + `/messages/${ownerMessage.id}/report-preview`, "reporter");
  const body = chatReportPreviewSchema.parse(await response.json());
  expect(body).toEqual({ audience: "staff", messageVersion: 1, hasOpenReport: false, evidenceDays: 30, backupDays: 30 });
});

it("routes the report to staff and to nobody in the community, including the owner", async () => {
  const response = await submit(ownerMessage.id, "reporter", { expectedMessageVersion: 1, reason: "Concerning the owner" });
  expect(response.status).toBe(201);
  ownerReport = chatReportReceiptSchema.parse(await response.json()).id;
  expect(stored(ownerReport)).toMatchObject({ evidenceText: "The only owner speaks", reason: "Concerning the owner" });
  const paths = ["", "/summary", `/${ownerReport}`];
  for (const name of ["member", "reporter", "coOwner"] as const) {
    for (const path of paths) {
      const answer = await get(`/api/communities/${communityId}/chat/reports${path}`, name);
      expect(answer.status).toBe(404);
    }
  }
  // The owner's own review list is empty and their count is not available; the reporter sees only a status.
  expect((await get(`/api/communities/${communityId}/chat/reports`, "soleOwner")).status).toBe(200);
  expect(chatReportListSchema.parse(await (await get(`/api/communities/${communityId}/chat/reports`, "soleOwner")).json()).items).toEqual([]);
  expect(chatReportSummarySchema.parse(await (await get(`/api/communities/${communityId}/chat/reports/summary`, "soleOwner")).json())).toEqual({ open: 0 });
  expect((await get(`/api/communities/${communityId}/chat/reports/${ownerReport}`, "soleOwner")).status).toBe(404);
  expect(chatReportMineSchema.parse(await (await get(`/api/communities/${communityId}/chat/reports/mine`, "reporter")).json()).items.map((item) => item.id)).toEqual([ownerReport]);
});

it("shows staff only that report with the community name and writes an access log row for every call", async () => {
  expect(staffSessionSchema.parse(await (await get("/api/staff/session", "staff")).json())).toEqual({ staff: true });
  const beforeLog = log().length;
  const reports = await staffList();
  expect(reports.items).toHaveLength(1);
  expect(reports.items[0]).toMatchObject({
    id: ownerReport, communityId, communityName: "Staff reports community", feed: "community", status: "open", expired: false,
    reporterDisplayName: "Reporter", reportedDisplayName: "Owner", reason: "Concerning the owner",
    evidence: { text: "The only owner speaks", attachment: null }, outcome: null, version: 1,
  });
  const detail = staffChatReportItemSchema.parse(await (await get(`/api/staff/chat-reports/${ownerReport}`, "staff")).json());
  expect(detail.id).toBe(ownerReport);
  expect(Object.keys(detail)).not.toContain("liveMessage");
  expect(log().slice(beforeLog).map(({ action, reportId, staffAccountId }) => ({ action, reportId, staffAccountId }))).toEqual([
    { action: "list", reportId: null, staffAccountId: accountId("staff") },
    { action: "view", reportId: ownerReport, staffAccountId: accountId("staff") },
  ]);
  expect((await get("/api/staff/session", "nobody")).status).toBe(200);
  expect(log().length).toBe(beforeLog + 2);
});

it("gives staff no other access to the community", async () => {
  for (const path of [
    `/api/communities/${communityId}/members`, `/api/communities/${communityId}/members/access`, `${base()}/messages`, `${base()}/pins`, `${base()}/changes`,
    `/api/communities/${communityId}/chat/search?q=owner`, `/api/communities/${communityId}/chat/reports`, `/api/communities/${communityId}/chat/reports/summary`,
    `/api/communities/${communityId}/chat/reports/${ownerReport}`, `/api/communities/${communityId}/chat/reports/mine`, `/api/communities/${communityId}/settings/chat-history`,
    `${base()}/messages/${ownerMessage.id}/report-preview`,
  ]) {
    const response = await get(path, "staff");
    expect(response.status, path).toBe(404);
  }
  expect((await submit(ownerMessage.id, "staff")).status).toBe(404);
  expect((await app.request(`/api/communities/${communityId}/chat/reports/${ownerReport}/resolve`, {
    cookie: cookies.staff, headers: { "idempotency-key": randomUUID() }, json: { outcome: "no-action", expectedVersion: 1 },
  })).status).toBe(404);
  expect(stored(ownerReport).status).toBe("open");
});

it("treats an unlisted account like any other account and returns 404 for the staff endpoints", async () => {
  expect(staffSessionSchema.parse(await (await get("/api/staff/session", "nobody")).json())).toEqual({ staff: false });
  const beforeLog = log().length;
  for (const path of ["/api/staff/chat-reports", `/api/staff/chat-reports/${ownerReport}`]) expect((await get(path, "nobody")).status).toBe(404);
  expect((await resolve(ownerReport, "nobody", { outcome: "no-action", expectedVersion: 1 })).status).toBe(404);
  expect((await get("/api/staff/chat-reports", "soleOwner")).status).toBe(404);
  expect(log()).toHaveLength(beforeLog);
  expect(stored(ownerReport).status).toBe("open");
});

it("does not treat the listed account as staff while its email is unverified or it is signed out", async () => {
  app.db.update(user).set({ emailVerified: false }).where(eq(user.id, accountId("staff"))).run();
  for (const path of ["/api/staff/session", "/api/staff/chat-reports"]) expect((await get(path, "staff")).status).toBe(401);
  app.db.update(user).set({ emailVerified: true }).where(eq(user.id, accountId("staff"))).run();
  expect((await app.request("/api/staff/session")).status).toBe(401);
  expect((await app.request("/api/staff/chat-reports")).status).toBe(401);
  expect((await get("/api/staff/chat-reports", "staff")).status).toBe(200);
});

const reviewPath = (suffix = "") => `/api/communities/${communityId}/chat/reports${suffix}`;
const setCoOwner = (change: { role?: "owner" | "member"; status?: "active" | "suspended" }) =>
  app.db.update(membership).set(change).where(eq(membership.id, membershipOf("coOwner").id)).run();

it("keeps a staff-audience report with staff when a co-owner is added later", async () => {
  expect(stored(ownerReport).audience).toBe("staff");
  setCoOwner({ role: "owner" });
  expect((await staffList()).items.map((item) => item.id)).toEqual([ownerReport]);
  expect((await get(`/api/staff/chat-reports/${ownerReport}`, "staff")).status).toBe(200);
  expect(chatReportListSchema.parse(await (await get(reviewPath(), "coOwner")).json()).items).toEqual([]);
  expect(chatReportSummarySchema.parse(await (await get(reviewPath("/summary"), "coOwner")).json())).toEqual({ open: 0 });
  expect((await get(reviewPath(`/${ownerReport}`), "coOwner")).status).toBe(404);
  expect((await app.request(reviewPath(`/${ownerReport}/resolve`), {
    cookie: cookies.coOwner, headers: { "idempotency-key": randomUUID() }, json: { outcome: "no-action", expectedVersion: 1 },
  })).status).toBe(404);
  expect(stored(ownerReport).status).toBe("open");
  setCoOwner({ role: "member" });
});

it("keeps an owners-audience report with the owners when the other owners leave, and never shows it to staff", async () => {
  setCoOwner({ role: "owner" });
  const preview = chatReportPreviewSchema.parse(await (await get(base() + `/messages/${ownerMessage.id}/report-preview`, "member")).json());
  expect(preview.audience).toBe("owners");
  const toOwners = chatReportReceiptSchema.parse(await (await submit(ownerMessage.id, "member", { expectedMessageVersion: 1, reason: "Seen by owners" })).json());
  expect(stored(toOwners.id).audience).toBe("owners");
  expect(chatReportListSchema.parse(await (await get(reviewPath(), "coOwner")).json()).items.map((item) => item.id)).toEqual([toOwners.id]);
  expect(chatReportListSchema.parse(await (await get(reviewPath(), "soleOwner")).json()).items).toEqual([]);
  // A report about a member routes to the owners, never to staff.
  const bystander = await post("A member speaks", "member");
  const aboutMember = chatReportReceiptSchema.parse(await (await submit(bystander.id, "reporter")).json());
  expect(stored(aboutMember.id).audience).toBe("owners");
  for (const leave of [{ role: "member" as const }, { role: "owner" as const, status: "suspended" as const }]) {
    setCoOwner({ status: "active", ...leave });
    // The reported owner is the only active owner again, but these reports were disclosed as going to owners.
    expect((await staffList()).items.map((item) => item.id)).toEqual([ownerReport]);
    for (const id of [toOwners.id, aboutMember.id]) expect((await get(`/api/staff/chat-reports/${id}`, "staff")).status).toBe(404);
    expect((await resolve(toOwners.id, "staff", { outcome: "no-action", expectedVersion: 1 })).status).toBe(404);
    // Nobody qualifies to review them, and the reported owner still cannot see theirs.
    expect(chatReportListSchema.parse(await (await get(reviewPath(), "soleOwner")).json()).items.map((item) => item.id)).toEqual([aboutMember.id]);
    expect((await get(reviewPath(`/${toOwners.id}`), "soleOwner")).status).toBe(404);
  }
  expect(stored(toOwners.id).status).toBe("open");
  setCoOwner({ role: "member", status: "active" });
  expect((await staffList()).items.map((item) => item.id)).toEqual([ownerReport]);
});

it("lists staff reports across communities with the right community name, newest first and bounded", async () => {
  const secondMessage = await post("The second owner speaks", "soleOwnerTwo", secondCommunityId);
  const second = chatReportReceiptSchema.parse(await (await submit(secondMessage.id, "reporterTwo", { expectedMessageVersion: 1 }, secondCommunityId)).json());
  const all = await staffList();
  expect(all.items.map((item) => [item.id, item.communityName])).toEqual([[second.id, "Second reports community"], [ownerReport, "Staff reports community"]]);
  const page = await staffList("staff", "?limit=1");
  expect(page.items.map((item) => item.id)).toEqual([second.id]);
  expect(page.nextCursor).not.toBeNull();
  expect((await staffList("staff", `?limit=1&cursor=${page.nextCursor}`)).items.map((item) => item.id)).toEqual([ownerReport]);
  expect((await get("/api/staff/chat-reports?cursor=garbage", "staff")).status).toBe(400);
  // Staff reach nothing else in the second community either.
  expect((await get(`/api/communities/${secondCommunityId}/members`, "staff")).status).toBe(404);
  expect((await get(`${base(secondCommunityId)}/messages`, "staff")).status).toBe(404);
});

it("withholds expired evidence from staff and purges it", async () => {
  const target = await post("Expires for staff", "soleOwner");
  const made = chatReportReceiptSchema.parse(await (await submit(target.id, "member", { expectedMessageVersion: 1, reason: "Staff expiry" })).json());
  app.db.update(chatMessageReport).set({ expiresAt: new Date() }).where(eq(chatMessageReport.id, made.id)).run();
  const detail = staffChatReportItemSchema.parse(await (await get(`/api/staff/chat-reports/${made.id}`, "staff")).json());
  expect(detail).toMatchObject({ expired: true, evidence: null, reason: null, reportedDisplayName: "Owner", communityName: "Staff reports community" });
  expect(stored(made.id)).toMatchObject({ evidenceText: null, reason: null });
  expect(stored(ownerReport).evidenceText).toBe("The only owner speaks");
});

it("lets staff resolve a report once with a recorded outcome and does not suspend anyone", async () => {
  const before = log().length;
  const key = randomUUID();
  const body = { outcome: "community-suspended", note: "  Escalated  ", expectedVersion: 1 };
  const response = await resolve(ownerReport, "staff", body, key);
  expect(response.status).toBe(200);
  const done = staffChatReportItemSchema.parse(await response.json());
  expect(done).toMatchObject({ status: "resolved", outcome: "community-suspended", version: 2, note: "Escalated", communityName: "Staff reports community" });
  expect(stored(ownerReport)).toMatchObject({ resolvedByStaffId: accountId("staff"), resolverId: null });
  expect(membershipOf("soleOwner").status).toBe("active");
  expect(app.db.select().from(user).where(eq(user.id, accountId("soleOwner"))).get()?.status).toBe("active");
  expect(staffChatReportItemSchema.parse(await (await resolve(ownerReport, "staff", body, key)).json())).toEqual(done);
  const conflict = await resolve(ownerReport, "staff", { ...body, outcome: "account-suspended" }, key);
  expect(conflict.status).toBe(409);
  expect(await code(conflict)).toBe("MUTATION_OPERATION_CONFLICT");
  const stale = await resolve(ownerReport, "staff", body);
  expect(stale.status).toBe(409);
  expect(await code(stale)).toBe("CHAT_REPORT_VERSION_CONFLICT");
  expect(log().slice(before).filter((entry) => entry.action === "resolve").map((entry) => entry.reportId)).toEqual([ownerReport, ownerReport]);
  // The reporter sees the report is resolved, and nothing more.
  const mine = chatReportMineSchema.parse(await (await get(`/api/communities/${communityId}/chat/reports/mine`, "reporter")).json());
  expect(mine.items.find((item) => item.id === ownerReport)?.status).toBe("resolved");
});

it("accepts the other staff outcome and rejects community outcomes and malformed requests", async () => {
  const target = await post("Second staff outcome", "soleOwnerTwo", secondCommunityId);
  const made = chatReportReceiptSchema.parse(await (await submit(target.id, "reporterTwo", { expectedMessageVersion: 1 }, secondCommunityId)).json());
  for (const json of [{ outcome: "message-removed", expectedVersion: 1 }, { outcome: "member-action", expectedVersion: 1 }, { outcome: "no-action" }, { outcome: "no-action", expectedVersion: 1, note: "x".repeat(501) }]) {
    expect((await resolve(made.id, "staff", json)).status).toBe(400);
  }
  expect((await app.request(`/api/staff/chat-reports/${made.id}/resolve`, { cookie: cookies.staff, json: { outcome: "no-action", expectedVersion: 1 } })).status).toBe(400);
  expect(staffChatReportItemSchema.parse(await (await resolve(made.id, "staff", { outcome: "account-suspended", expectedVersion: 1 })).json())).toMatchObject({ outcome: "account-suspended" });
});

it("refuses a staff-bound report when staff are not configured and keeps no stored evidence", async () => {
  const bare = await openTestApp();
  try {
    await bare.register("bare-owner@example.test");
    await bare.register("bare-reporter@example.test");
    const owner = await bare.signIn("bare-owner@example.test");
    const reporter = await bare.signIn("bare-reporter@example.test");
    const id = await createBare(bare, owner);
    const token = await invitation(bare, id, owner, "bare-reporter@example.test");
    expect((await bare.request(`/api/invitations/${token}/accept`, { cookie: reporter, json: { displayName: "Reporter", guidelinesAccepted: true, guidelines: "Be kind." } })).status).toBe(201);
    const message = chatMessageSchema.parse(await (await bare.request(`/api/communities/${id}/chat/community/messages`, { cookie: owner, headers: { "idempotency-key": randomUUID() }, json: { body: "Hello" } })).json());
    const preview = chatReportPreviewSchema.parse(await (await bare.request(`/api/communities/${id}/chat/community/messages/${message.id}/report-preview`, { cookie: reporter })).json());
    expect(preview.audience).toBe("unavailable");
    const refused = await bare.request(`/api/communities/${id}/chat/community/messages/${message.id}/reports`, { cookie: reporter, headers: { "idempotency-key": randomUUID() }, json: { expectedMessageVersion: 1 } });
    expect(refused.status).toBe(409);
    expect(await code(refused)).toBe("CHAT_REPORT_NO_REVIEWER");
    expect(bare.db.select().from(chatMessageReport).all()).toEqual([]);
    expect((await bare.request("/api/staff/chat-reports", { cookie: owner })).status).toBe(404);
    expect(staffSessionSchema.parse(await (await bare.request("/api/staff/session", { cookie: owner })).json())).toEqual({ staff: false });
  } finally {
    await bare.close();
  }
});

async function createBare(target: TestApp, cookie: string) {
  const response = await target.request("/api/communities", {
    cookie, headers: { "idempotency-key": randomUUID() },
    json: { name: "Bare community", purpose: "Talk together", guidelines: "Be kind.", theme: "grove", displayName: "Owner" },
  });
  expect(response.status).toBe(201);
  return communitySchema.parse(await response.json()).id;
}

async function invitation(target: TestApp, id: string, cookie: string, address: string) {
  expect((await target.request(`/api/communities/${id}/invitations`, { cookie, json: { email: address } })).status).toBe(201);
  const mail = target.inbox.messages.findLast((item) => item.to === address);
  const token = mail ? mailedLink(mail.text).pathname.split("/").at(-1) : undefined;
  if (!token) throw new Error("Missing invitation token");
  return token;
}
