import { currentTermsVersion } from "#contracts/legal";
import { randomBytes, randomUUID } from "node:crypto";
import { signJWT } from "better-auth/crypto";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, expect, it } from "vitest";
import { z } from "zod";
import { generatedInvitationSchema } from "#invitations/contracts";
import { placeholderEmail } from "#platform/api";
import { membership, user } from "#platform/api/schema";
import { createCommunity, createPerson } from "../testing/community-world.js";
import type { Person } from "../testing/community-world.js";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";
import { verification } from "../db/schema/auth.js";

let app: TestApp;
let owner: Person;
let communityId: string;
const password = "long-test-password";

beforeEach(async () => {
  app = await openTestApp();
  owner = await createPerson(app, "owner@example.test");
  communityId = await createCommunity(app, owner, "First Garden");
});

afterEach(async () => app?.close());

async function allowEmailFreeJoins() {
  const response = await app.request(`/api/communities/${communityId}/settings/email-policy`, {
    method: "PATCH", cookie: owner.cookie, json: { emailPolicy: "no-email-required", expectedPolicy: "verified-email-required" },
  });
  expect(response.status).toBe(200);
}

async function newLink() {
  const response = await app.request(`/api/communities/${communityId}/invitations/generate-unbound`, {
    cookie: owner.cookie, json: { operationId: randomUUID(), recipientLabel: "Private recipient note" },
  });
  expect(response.status).toBe(201);
  const { url } = z.object({ url: z.url() }).parse(await response.json());
  return "/api" + new URL(url).pathname;
}

function registration(username: string, displayName: string) {
  return {
    username, password, enrollmentKey: randomBytes(32).toString("base64url"), ageConfirmed: true, termsVersion: currentTermsVersion,
    acceptance: { displayName, guidelines: "Be kind", guidelinesAccepted: true },
  };
}

function signIn(username: string) {
  return app.request("/api/auth/sign-in/username", { json: { username, password } });
}

it("requires age confirmation before creating an account by invitation", async () => {
  await allowEmailFreeJoins();
  const path = await newLink() + "/enrollment";
  const { username, password: suppliedPassword, enrollmentKey, acceptance } = registration("unconfirmed-age", "Willow");
  const input = { username, password: suppliedPassword, enrollmentKey, acceptance, termsVersion: currentTermsVersion };
  expect((await app.request(path, { json: { ...input, ageConfirmed: true, termsVersion: "outdated" } })).status).toBe(400);
  expect((await app.request(path, { json: input })).status).toBe(400);
  expect((await app.request(path, { json: { ...input, ageConfirmed: false } })).status).toBe(400);
  expect((await app.request(path, { json: { ...input, ageConfirmed: "true" } })).status).toBe(400);
  expect((await app.request(path, { json: { ...input, ageConfirmed: 1 } })).status).toBe(400);
  expect(app.db.select().from(user).where(eq(user.status, "staged")).all()).toHaveLength(0);
  expect((await signIn(username)).status).toBe(401);
});

function sessionCookie(response: Response) {
  const cookie = response.headers.getSetCookie().find((value) => value.includes("better-auth.session_token="));
  expect(cookie).toContain("HttpOnly");
  if (!cookie) throw new Error("Expected a session cookie");
  return cookie.split(";", 1).join("");
}

it("lets an owner offer email-free joins, preserves the selected account and keeps the username private", async () => {
  const disabled = await app.request(`/api/communities/${communityId}/invitations/generate-unbound`, {
    cookie: owner.cookie, json: { operationId: randomUUID() },
  });
  expect(disabled.status).toBe(409);
  await allowEmailFreeJoins();
  const path = await newLink();
  const preview = await app.request(path + "/enrollment");
  expect(preview.status).toBe(200);
  expect(await preview.text()).not.toContain("Private recipient note");
  const input = registration("Garden-Cat", "Willow");
  const blocked = await app.request(path + "/enrollment", {
    json: { ...input, acceptance: { ...input.acceptance, guidelines: "Stale guidelines" } },
  });
  expect(blocked.status).toBe(409);
  expect(blocked.headers.getSetCookie()).toHaveLength(0);
  expect((await signIn(input.username)).status).toBe(401);
  await app.restart();
  const joined = await app.request(path + "/enrollment", { json: input });
  expect(joined.status).toBe(201);
  const registered = app.db.select().from(user).where(eq(user.username, "garden-cat")).get();
  expect(registered?.termsVersion).toBe(currentTermsVersion);
  expect(registered?.termsAcceptedAt).toBeInstanceOf(Date);
  const joinedBody = await joined.text();
  expect(joinedBody).not.toMatch(/placeholder\.invalid|garden-cat/i);
  expect((await app.request(path + "/enrollment", { json: input })).status).toBe(201);
  expect((await app.request(path + "/enrollment", { json: registration("different", "Bramble") })).status).toBe(404);

  const signedIn = await signIn(" ＧＡＲＤＥＮ-cat ");
  expect(signedIn.status).toBe(200);
  expect(await signedIn.text()).not.toContain("placeholder.invalid");
  const cookie = sessionCookie(signedIn);
  const session = await app.request("/api/session", { cookie });
  expect(session.status).toBe(200);
  expect(await session.json()).toMatchObject({ email: null });
  const outsideId = await createCommunity(app, owner, "Other Garden");
  expect((await app.request(`/api/communities/${communityId}/home`, { cookie })).status).toBe(200);
  expect((await app.request(`/api/communities/${outsideId}/home`, { cookie })).status).toBe(404);
  expect(await (await app.request("/api/auth/get-session", { cookie })).text()).not.toContain("placeholder.invalid");
  const roster = await app.request(`/api/communities/${communityId}/members`, { cookie: owner.cookie });
  expect(roster.status).toBe(200);
  const body = await roster.text();
  expect(body).toContain("Willow");
  expect(body).not.toMatch(/garden-cat|placeholder\.invalid/i);
  const joinedMember = app.db.select().from(membership).where(eq(membership.displayName, "Willow")).get();
  if (!joinedMember?.accountId) throw new Error("Expected an admitted member");
  app.db.update(user).set({ status: "suspended" }).where(eq(user.id, joinedMember.accountId)).run();
  expect((await signIn(input.username)).status).toBe(401);
  expect((await app.request("/api/session", { cookie })).status).toBe(401);
});

it("allocates a normalized username once and lets the losing enrollment retry with another username", async () => {
  await allowEmailFreeJoins();
  const paths = [await newLink(), await newLink()] as const;
  const inputs = [registration("garden-cat", "Willow"), registration("ＧＡＲＤＥＮ-CAT", "Bramble")] as const;
  const [first, second] = await Promise.all([
    app.request(paths[0] + "/enrollment", { json: inputs[0] }),
    app.request(paths[1] + "/enrollment", { json: inputs[1] }),
  ]);
  expect([first.status, second.status].sort()).toEqual([201, 409]);
  const failed = first.status === 409 ? 0 : 1;
  const retried = await app.request(paths[failed] + "/enrollment", { json: { ...inputs[failed], username: "garden-owl" } });
  expect(retried.status).toBe(201);
});

it("accepts legacy-length hyphenated usernames after normalizing case and compatibility forms", async () => {
  await allowEmailFreeJoins();
  const long = "a-" + "b".repeat(30);
  for (const [entered, normalized] of [["Ｍ－７", "m-7"], [long.toUpperCase(), long]] as const) {
    const path = await newLink() + "/enrollment";
    const input = registration(entered, "Member " + normalized);
    for (const username of ["a-", long + "z"]) {
      expect((await app.request(path, { json: { ...input, username } })).status).toBe(400);
    }
    expect((await app.request(path, { json: input })).status).toBe(201);
    expect((await signIn(normalized)).status).toBe(200);
  }
});

it("declines an admitted account's raw reserved address at email flow entry points", async () => {
  await allowEmailFreeJoins();
  const path = await newLink() + "/enrollment";
  const input = registration("reserved-test", "Reserved Test");
  expect((await app.request(path, { json: input })).status).toBe(201);
  const cookie = sessionCookie(await signIn(input.username));
  const { id } = z.object({ id: z.string(), email: z.null() }).parse(await (await app.request("/api/session", { cookie })).json());
  const email = placeholderEmail(id);
  expect(app.db.select({ email: user.email }).from(user).where(eq(user.id, id)).get()).toEqual({ email });
  const rawEmail = email.toUpperCase();
  for (const [path, status] of [
    ["sign-up/email", 400], ["sign-in/email", 401], ["send-verification-email", 200],
    ["request-password-reset", 200], ["request-contact-email", 400],
  ] as const) {
    const json = path === "request-contact-email" ? { email: " " + rawEmail + " ", password }
      : { email: rawEmail, password, name: "Test", ...(path === "sign-up/email" ? { ageConfirmed: true, termsVersion: currentTermsVersion } : {}) };
    const response = await app.request("/api/auth/" + path, { json });
    expect(response.status).toBe(status);
    const body = await response.text();
    expect(body).not.toMatch(/placeholder\.invalid/i);
    if (path === "sign-up/email") expect(JSON.parse(body)).toMatchObject({ code: "INVALID_EMAIL" });
    expect(response.headers.getSetCookie()).toHaveLength(0);
  }
  const invitation = await app.request(`/api/communities/${communityId}/invitations`, { cookie: owner.cookie, json: { email } });
  expect(invitation.status).toBe(400);
  const { secret } = await app.auth().$context;
  const token = await signJWT({ email, userId: id }, secret, 60);
  const verificationResponse = await app.request("/api/auth/verify-email?token=" + encodeURIComponent(token));
  expect(verificationResponse.status).toBe(400);
  expect(await verificationResponse.text()).not.toContain("placeholder.invalid");
  expect(app.db.select({ verified: user.emailVerified }).from(user).where(eq(user.id, id)).get()).toEqual({ verified: false });
  expect(app.db.select().from(verification).all()).toHaveLength(0);
  expect(app.inbox.messages).toHaveLength(0);
});

it("checks invite binding, owner privileges, latest policy, and proof on registration retry", async () => {
  await allowEmailFreeJoins();
  const bound = await app.request(`/api/communities/${communityId}/invitations/generate`, {
    cookie: owner.cookie, json: { email: "recipient@example.test" },
  });
  const boundPath = "/api" + new URL(generatedInvitationSchema.parse(await bound.json()).url).pathname;
  const input = registration("limited-gardener", "Limited Gardener");
  expect((await app.request(boundPath + "/enrollment")).status).toBe(404);
  expect((await app.request(boundPath + "/enrollment", { json: input })).status).toBe(404);

  const path = await newLink() + "/enrollment";
  expect((await app.request(path, { json: {
    ...input, acceptance: { ...input.acceptance, guidelines: "Old guidelines" },
  } })).status).toBe(409);
  const anotherPath = await newLink() + "/enrollment";
  expect((await app.request(anotherPath, { json: input })).status).toBe(404);
  expect((await app.request(path, { json: { ...input, password: "wrong-test-password" } })).status).toBe(404);
  const policyPath = `/api/communities/${communityId}/settings/email-policy`;
  const tighten = { emailPolicy: "verified-email-required", expectedPolicy: "no-email-required" };
  const outsider = await createPerson(app, "outsider@example.test");
  expect((await app.request(policyPath, { method: "PATCH", cookie: outsider.cookie, json: tighten })).status).toBe(404);
  expect((await app.request(policyPath, { method: "PATCH", cookie: owner.cookie, json: tighten })).status).toBe(200);
  expect((await app.request(path)).status).toBe(404);
  expect((await app.request(path, { json: input })).status).toBe(404);
  await allowEmailFreeJoins();
  expect((await app.request(path, { json: input })).status).toBe(201);
  expect((await app.request(path, { json: { ...input, username: "another-username" } })).status).toBe(404);
  expect((await app.request(path, { json: input })).status).toBe(201);
});

it("uses the same account when adding a verified email and protects the confirmation proof", async () => {
  await allowEmailFreeJoins();
  const path = await newLink() + "/enrollment";
  const input = registration("same-gardener", "Same Gardener");
  expect((await app.request(path, { json: input })).status).toBe(201);
  const cookie = sessionCookie(await signIn(input.username));
  const original = z.object({ id: z.string(), email: z.null() }).parse(await (await app.request("/api/session", { cookie })).json());
  const email = "later-verified@example.test";
  const requestEmail = () => app.request("/api/auth/request-contact-email", { cookie, json: { email, password } });
  app.setMailUnavailable(true);
  expect((await requestEmail()).status).toBe(503);
  expect(app.db.select().from(verification).all()).toHaveLength(0);
  app.setMailUnavailable(false);
  expect((await requestEmail()).status).toBe(200);
  const mail = app.inbox.messages.find((item) => item.to === email);
  if (!mail) throw new Error("Expected synthetic verification mail");
  const link = new URL(mail.text.trim());
  const token = new URLSearchParams(link.hash.slice(1)).get("verifyEmail");
  if (!token) throw new Error("Expected verification proof");
  expect(JSON.stringify(app.db.select().from(verification).all())).not.toContain(email);
  expect(JSON.stringify(app.db.select().from(verification).all())).not.toContain(token);
  expect(app.db.select({ id: user.id }).from(user).where(eq(user.email, email)).get()).toBeUndefined();
  const verify = (provingCookie: string) => app.request("/api/auth/verify-contact-email", { cookie: provingCookie, json: { token } });
  expect((await verify(owner.cookie)).status).toBe(400);
  expect((await verify(cookie)).status).toBe(200);
  expect((await verify(cookie)).status).toBe(400);
  const emailSignIn = await app.request("/api/auth/sign-in/email", { json: { email, password } });
  expect(emailSignIn.status).toBe(200);
  expect(await (await app.request("/api/session", { cookie: sessionCookie(emailSignIn) })).json())
    .toMatchObject({ id: original.id, email, useAccountIdForStorage: true });
  expect((await signIn(input.username)).status).toBe(200);
  expect((await app.request("/api/auth/request-password-reset", { json: { email, redirectTo: "/reset-password" } })).status).toBe(200);
  await app.request("/api/dev/inbox");
  const reset = app.inbox.messages.find((message) => message.to === email && message.subject === "Reset your Folkstead password");
  if (!reset) throw new Error("Expected an email recovery link");
  const resetToken = new URL(reset.text.trim()).pathname.split("/").at(-1);
  expect((await app.request("/api/auth/reset-password", { json: { token: resetToken, newPassword: "replacement-test-password" } })).status).toBe(200);
  expect((await signIn(input.username)).status).toBe(401);
  const updated = await app.request("/api/auth/sign-in/username", { json: { username: input.username, password: "replacement-test-password" } });
  expect(updated.status).toBe(200);
  expect(await (await app.request("/api/session", { cookie: sessionCookie(updated) })).json()).toMatchObject({ id: original.id });
});

it("can add a private username to a verified account without changing its email sign-in", async () => {
  expect((await app.request("/api/auth/set-username", {
    cookie: owner.cookie, json: { username: "garden-owner", password: "wrong-test-password" },
  })).status).toBe(401);
  expect((await app.request("/api/auth/set-username", {
    cookie: owner.cookie, json: { username: " Ｇarden-Owner ", password },
  })).status).toBe(200);
  const response = await signIn("garden-owner");
  expect(response.status).toBe(200);
  expect(await (await app.request("/api/auth/sign-in-settings", { cookie: sessionCookie(response) })).json())
    .toEqual({ username: "garden-owner", email: "owner@example.test" });
  expect(await app.signIn("owner@example.test")).toBeTruthy();
});

it("rate limits generic failed username sign-ins in non-local mode", async () => {
  const productionAuth = await openTestApp({ local: false });
  try {
    const statuses: number[] = [];
    for (let index = 0; index < 12; index++) {
      const response = await productionAuth.request("/api/auth/sign-in/username", {
        headers: { "x-forwarded-for": "192.0.2.3" }, json: { username: "missing-gardener", password },
      });
      statuses.push(response.status);
    }
    expect(statuses[0]).toBe(401);
    expect(statuses).toContain(429);
  } finally {
    await productionAuth.close();
  }
});
