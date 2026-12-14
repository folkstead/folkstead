import { createHash, randomBytes, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { z } from "zod";
import { activityPageSchema } from "#contracts/activity-log";
import { accountSessionSchema } from "#contracts/account";
import { communityActivity, membership, passkey, user } from "#platform/api/schema";
import { communityPasswordReset, session } from "../db/schema/auth.js";
import { pushDevice, pushJob } from "../db/schema/notifications.js";
import { addMember, createCommunity, createPerson } from "../testing/community-world.js";
import type { Person } from "../testing/community-world.js";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";

const username = "recovery-member";
const oldPassword = "initial-test-password";
const newPassword = "different-test-password";
const acceptance = { displayName: "Willow", guidelines: "Be kind", guidelinesAccepted: true };
let app: TestApp;
let owner: Person;
let communityId: string;
let member: typeof membership.$inferSelect;

beforeEach(async () => {
  app = await openTestApp();
  owner = await createPerson(app, "recovery-owner@example.test");
  communityId = await createCommunity(app, owner, "Recovery Garden");
  const path = await invite(communityId);
  const joined = await app.request(path + "/enrollment", { json: {
    username, password: oldPassword, enrollmentKey: randomBytes(32).toString("base64url"), acceptance,
  } });
  expect(joined.status).toBe(201);
  const row = app.db.select().from(membership).where(eq(membership.displayName, acceptance.displayName)).get();
  if (!row) throw new Error("Expected admitted member");
  member = row;
});

afterEach(async () => app?.close());

async function invite(id: string) {
  const path = `/api/communities/${id}`;
  expect((await app.request(path + "/settings/email-policy", { method: "PATCH", cookie: owner.cookie,
    json: { emailPolicy: "no-email-required", expectedPolicy: "verified-email-required" } })).status).toBe(200);
  const response = await app.request(path + "/invitations/generate-unbound", { cookie: owner.cookie, json: { operationId: randomUUID() } });
  expect(response.status).toBe(201);
  return "/api" + new URL(z.object({ url: z.url() }).parse(await response.json()).url).pathname;
}

function issue(cookie = owner.cookie, scope = communityId, subjectId = member.id) {
  return app.request(`/api/communities/${scope}/members/${subjectId}/password-reset-link`, { method: "POST", cookie });
}

async function tokenFrom(response: Response) {
  expect(response.status).toBe(201);
  const { url, expiresAt } = z.object({ url: z.url(), expiresAt: z.iso.datetime() }).parse(await response.json());
  expect(new Date(expiresAt).getTime() - Date.now()).toBeGreaterThan(86_390_000);
  expect(new Date(expiresAt).getTime() - Date.now()).toBeLessThanOrEqual(86_400_000);
  const parsed = new URL(url);
  expect(parsed.pathname).toBe("/reset-password");
  expect(parsed.search).toBe("");
  return z.string().regex(/^[A-Za-z0-9_-]{43}$/).parse(new URLSearchParams(parsed.hash.slice(1)).get("communityReset"));
}

function redeem(token: string, password = newPassword) {
  return app.request("/api/auth/redeem-community-password-reset", { json: { token, password } });
}

function signIn(password: string) {
  return app.request("/api/auth/sign-in/username", { json: { username, password } });
}

async function cookieFor(password: string) {
  const response = await signIn(password);
  expect(response.status).toBe(200);
  const cookie = response.headers.getSetCookie().find((value) => value.startsWith("better-auth.session_token="));
  if (!cookie) throw new Error("Expected a session cookie");
  return cookie.split(";", 1).join("");
}

it("issues a 24-hour link that works once and ends existing sessions", async () => {
  const oldCookies = [await cookieFor(oldPassword), await cookieFor(oldPassword)];
  const expiresAt = new Date(Date.now() + 120_000);
  for (const oldSession of app.db.select().from(session).where(eq(session.userId, member.accountId)).all()) {
    const deviceId = randomUUID();
    app.db.insert(pushDevice).values({ id: deviceId, accountId: member.accountId, sessionId: oldSession.id,
      endpoint: "https://push.example.test/" + deviceId, p256dh: "synthetic", auth: "synthetic", expiresAt }).run();
    app.db.insert(pushJob).values({ id: randomUUID(), communityId, actorId: member.id, recipientId: member.id,
      category: "direct-message", messageId: "synthetic-message", deviceId, expiresAt, availableAt: new Date() }).run();
  }
  expect(app.db.select().from(pushJob).all()).toHaveLength(2);
  const first = await tokenFrom(await issue());
  const token = await tokenFrom(await issue());
  expect(token).not.toBe(first);
  const stored = app.db.select().from(communityPasswordReset).all();
  expect(stored).toMatchObject([{ subjectId: member.id, communityId, tokenHash: createHash("sha256").update(token).digest("hex") }]);
  expect(JSON.stringify(stored)).not.toContain(token);
  const log = await app.request(`/api/communities/${communityId}/admin/activity/search`, { cookie: owner.cookie, json: { name: "Willow" } });
  const activity = activityPageSchema.parse(await log.json());
  expect(activity.items.filter(({ kind }) => kind === "password-reset-link-issued")).toMatchObject([
    { actorName: "Organizer", subjectName: "Willow", self: false, reason: null },
    { actorName: "Organizer", subjectName: "Willow", self: false, reason: null },
  ]);
  expect(JSON.stringify(activity)).not.toMatch(/communityReset|placeholder\.invalid|recovery-member/);
  expect(JSON.stringify(activity)).not.toContain(token);
  expect((await redeem(first)).status).toBe(400);
  const modified = await app.request("/api/auth/redeem-community-password-reset", { json: {
    token, password: newPassword, accountId: owner.accountId,
  } });
  expect(modified.status).toBe(400);
  await app.restart();
  const results = await Promise.all([redeem(token), redeem(token)]);
  expect(results.map(({ status }) => status).sort()).toEqual([200, 400]);
  expect(results.every((response) => response.headers.getSetCookie().length === 0)).toBe(true);
  for (const cookie of oldCookies) expect((await app.request("/api/session", { cookie })).status).toBe(401);
  expect(app.db.select().from(pushDevice).all()).toEqual([]);
  expect(app.db.select().from(pushJob).all()).toEqual([]);
  expect((await signIn(oldPassword)).status).toBe(401);
  const cookie = await cookieFor(newPassword);
  const currentSession = async (cookie: string) => accountSessionSchema.parse(await (await app.request("/api/session", { cookie })).json());
  const { passwordResetNotice } = await currentSession(cookie);
  expect(passwordResetNotice).toBeDefined();
  const acknowledge = (cookie: string) => app.request("/api/session/password-reset-notice/acknowledge", { cookie, json: { noticeId: passwordResetNotice } });
  expect((await acknowledge(owner.cookie)).status).toBe(200);
  expect((await currentSession(cookie)).passwordResetNotice).toBe(passwordResetNotice);
  expect((await acknowledge(cookie)).status).toBe(200);
  expect((await currentSession(cookie)).passwordResetNotice).toBeUndefined();
  expect(app.inbox.messages).toHaveLength(0);
});

it("refuses a username sign-in that verified the old password before the reset committed", async () => {
  const token = await tokenFrom(await issue());
  const { internalAdapter } = await app.auth().$context;
  const entered = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const create = internalAdapter.createSession.bind(internalAdapter);
  // Delay session creation at the auth adapter so the real reset can commit between verification and the session insert.
  const delayed = vi.spyOn(internalAdapter, "createSession").mockImplementation(async (...args) => {
    entered.resolve();
    await resume.promise;
    return create(...args);
  });
  const pending = signIn(oldPassword);
  try {
    await Promise.race([entered.promise, pending.then(() => { throw new Error("Sign-in completed before session creation"); })]);
    expect((await redeem(token)).status).toBe(200);
    resume.resolve();
    const stale = await pending;
    expect(stale.status).toBe(401);
    expect(stale.headers.getSetCookie()).toHaveLength(0);
    expect(app.db.select().from(session).where(eq(session.userId, member.accountId)).all()).toEqual([]);
  } finally {
    resume.resolve();
    delayed.mockRestore();
    await pending;
  }
  await cookieFor(newPassword);
});

it("rejects out-of-scope actors and returns a single refusal for every ineligible target", async () => {
  const outside = await createCommunity(app, owner, "Outside Garden");
  const outsideAdmin = await createPerson(app, "outside-admin@example.test");
  const adminMembershipId = addMember(app, outside, outsideAdmin, "Outside admin");
  app.db.update(membership).set({ role: "admin" }).where(eq(membership.id, adminMembershipId)).run();
  expect((await issue(outsideAdmin.cookie)).status).toBe(404);
  expect((await issue(await cookieFor(oldPassword))).status).toBe(404);
  expect((await issue("")).status).toBe(401);
  const staleClaim = await app.request(`/api/communities/${communityId}/members/${member.id}/password-reset-link`, {
    method: "POST", cookie: owner.cookie, headers: { "x-folkstead-account": outsideAdmin.accountId },
  });
  expect(staleClaim.status).toBe(409);

  const verifiedId = addMember(app, communityId, outsideAdmin, "Verified member");
  const expected = { code: "COMMUNITY_PASSWORD_RESET_INELIGIBLE" };
  for (const subjectId of [verifiedId, adminMembershipId, randomUUID()]) {
    const refused = await issue(owner.cookie, communityId, subjectId);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual(expected);
  }
  app.db.update(membership).set({ status: "suspended" }).where(eq(membership.id, member.id)).run();
  expect(await (await issue()).json()).toEqual(expected);
  expect(app.db.select().from(communityPasswordReset).all()).toEqual([]);
  expect(app.db.select().from(communityActivity).where(eq(communityActivity.kind, "password-reset-link-issued")).all()).toEqual([]);
});

it("uses the signed-in admin as the actor and rejects an expired or demoted issuer’s link", async () => {
  const admin = await createPerson(app, "local-admin@example.test");
  const adminId = addMember(app, communityId, admin, "Recovery admin");
  const changeRole = (role: "member" | "admin", expectedAccessVersion: number) => app.request(`/api/communities/${communityId}/members/${adminId}/role`, {
    method: "PATCH", cookie: owner.cookie, json: { role, expectedAccessVersion },
  });
  expect((await changeRole("admin", 0)).status).toBe(200);
  const expired = await tokenFrom(await issue(admin.cookie));
  app.db.update(communityPasswordReset).set({ expiresAt: new Date(Date.now() - 1) }).where(eq(communityPasswordReset.subjectId, member.id)).run();
  const expiry = await redeem(expired);
  expect(expiry.status).toBe(400);
  const unavailable: unknown = await expiry.json();
  const token = await tokenFrom(await issue(admin.cookie));
  expect(app.db.select().from(communityActivity).where(eq(communityActivity.kind, "password-reset-link-issued")).all())
    .toMatchObject([{ actorId: adminId, actorName: "Recovery admin" }, { actorId: adminId, actorName: "Recovery admin" }]);
  expect((await changeRole("member", 1)).status).toBe(200);
  expect((await issue(admin.cookie)).status).toBe(404);
  const demoted = await redeem(token);
  expect(demoted.status).toBe(400);
  expect(await demoted.json()).toEqual(unavailable);
  expect((await changeRole("admin", 2)).status).toBe(200);
  expect((await redeem(token)).status).toBe(400);
  await cookieFor(oldPassword);
});

it("rolls back link replacement and redemption after write failures so each can be retried", async () => {
  const priorCookie = await cookieFor(oldPassword);
  const first = await tokenFrom(await issue());
  const hash = createHash("sha256").update(first).digest("hex");
  app.db.$client.exec(`CREATE TRIGGER reject_reset_audit BEFORE INSERT ON community_activity
    WHEN NEW.kind = 'password-reset-link-issued' BEGIN SELECT RAISE(ABORT, 'test audit failure'); END`);
  expect((await issue()).status).toBe(500);
  expect(app.db.select({ hash: communityPasswordReset.tokenHash }).from(communityPasswordReset).all()).toEqual([{ hash }]);
  app.db.$client.exec("DROP TRIGGER reject_reset_audit");
  const token = await tokenFrom(await issue());
  app.db.$client.exec("CREATE TRIGGER reject_session_removal BEFORE DELETE ON session BEGIN SELECT RAISE(ABORT, 'test session failure'); END");
  expect((await redeem(token)).status).toBe(500);
  expect((await app.request("/api/session", { cookie: priorCookie })).status).toBe(200);
  expect((await signIn(newPassword)).status).toBe(401);
  app.db.$client.exec("DROP TRIGGER reject_session_removal");
  expect((await redeem(token)).status).toBe(200);
  expect((await app.request("/api/session", { cookie: priorCookie })).status).toBe(401);
  await cookieFor(newPassword);
});

it("requires an independent credential before joining another community and refuses a link once one is added", async () => {
  const token = await tokenFrom(await issue());
  const cookie = await cookieFor(oldPassword);
  const second = await createCommunity(app, owner, "Second Garden");
  const path = await invite(second);
  const join = () => app.request(path + "/accept", { cookie, json: acceptance });
  const blocked = await join();
  expect(blocked.status).toBe(409);
  expect(await blocked.json()).toEqual({ code: "RECOVERY_METHOD_REQUIRED" });
  // The browser journey exercises real virtual WebAuthn. Here only the durable credential matters to the scope check.
  const keyId = randomUUID();
  app.db.insert(passkey).values({ id: keyId, userId: member.accountId, publicKey: "synthetic", credentialID: keyId,
    counter: 0, deviceType: "singleDevice", backedUp: false }).run();
  expect(await (await issue()).json()).toEqual({ code: "COMMUNITY_PASSWORD_RESET_INELIGIBLE" });
  expect((await redeem(token)).status).toBe(400);
  expect((await join()).status).toBe(201);
  app.db.delete(passkey).where(eq(passkey.id, keyId)).run();
  expect(await (await issue()).json()).toEqual({ code: "COMMUNITY_PASSWORD_RESET_INELIGIBLE" });
  expect((await redeem(token)).status).toBe(400);
  await cookieFor(oldPassword);
});

it("invalidates an outstanding link if the member verifies a contact email", async () => {
  const token = await tokenFrom(await issue());
  const cookie = await cookieFor(oldPassword);
  const email = "independent-recovery@example.test";
  expect((await app.request("/api/auth/request-contact-email", { cookie, json: { email, password: oldPassword } })).status).toBe(200);
  const message = app.inbox.messages.find(({ to }) => to === email);
  if (!message) throw new Error("Expected a verification message in the local test inbox");
  const verificationToken = new URLSearchParams(new URL(message.text.trim()).hash.slice(1)).get("verifyEmail");
  expect((await app.request("/api/auth/verify-contact-email", { cookie, json: { token: verificationToken } })).status).toBe(200);
  expect(await (await issue()).json()).toEqual({ code: "COMMUNITY_PASSWORD_RESET_INELIGIBLE" });
  expect((await redeem(token)).status).toBe(400);
  expect(app.db.select({ emailVerified: user.emailVerified }).from(user).where(eq(user.id, member.accountId)).get()).toEqual({ emailVerified: true });
  await cookieFor(oldPassword);
});
