import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.module.js";
import { session, verification } from "../db/schema.js";
import { createMailService, openLocalInbox } from "../mail/mail.service.js";
import { user } from "#platform/api/schema";
import { mailedLink } from "#platform/api-testing";
import type { LocalInbox } from "../mail/mail.service.js";
import type { MailService } from "#platform/api";

describe("platform authentication through HTTP", () => {
  const directory = mkdtempSync(join(tmpdir(), "folkstead-auth-"));
  const origin = "http://127.0.0.1:5173";
  const password = "long-test-password";
  let inbox: LocalInbox;
  let transport: MailService;
  let runtime: Awaited<ReturnType<typeof createApp>>;
  let serverUrl: string;
  let failMail = false;
  let verificationAttempts = 0;
  let pausedRecovery: Promise<void> | undefined;

  beforeAll(async () => {
    inbox = await openLocalInbox();
    transport = createMailService(inbox.url, "folkstead@example.test");
    runtime = await createApp(
      { origin, databasePath: join(directory, "test.sqlite"), secret: randomBytes(32).toString("hex"), local: true, nativeOrigins: [], staffEmails: [] },
      {
        async send(message) {
          if (message.subject.includes("Verify")) verificationAttempts++;
          if (message.subject.includes("Reset")) await pausedRecovery;
          if (failMail) throw new Error("Test mail outage");
          await transport.send(message);
        },
        close: () => transport.close(),
      },
      inbox,
    );
    await runtime.app.listen(0, "127.0.0.1");
    serverUrl = await runtime.app.getUrl();
  });

  afterAll(async () => {
    await runtime?.close();
    transport?.close();
    await inbox?.close();
    rmSync(directory, { recursive: true, force: true });
  });

  function request(path: string, options: { body?: object; cookie?: string; from?: string; signal?: AbortSignal } = {}) {
    const headers = new Headers({ origin: options.from ?? origin });
    if (options.cookie) headers.set("cookie", options.cookie);
    if (!options.body) return fetch(serverUrl + path, { headers, redirect: "manual" });
    headers.set("content-type", "application/json");
    return fetch(serverUrl + path, {
      method: "POST",
      headers,
      body: JSON.stringify(options.body),
      redirect: "manual",
      ...(options.signal ? { signal: options.signal } : {}),
    });
  }

  function signup(email: string) {
    return request("/api/auth/sign-up/email", { body: { email, password, name: "Test account", status: "suspended", ageConfirmed: true } });
  }

  it.each([{}, { ageConfirmed: false }, { ageConfirmed: "true" }])("requires explicit age confirmation at email signup (%j)", async (confirmation) => {
    const email = "missing-age-confirmation@example.test";
    const response = await request("/api/auth/sign-up/email", { body: { email, password, name: "Test account", ...confirmation } });
    expect(response.status).toBe(400);
    expect(runtime.db.select().from(user).where(eq(user.email, email)).get()).toBeUndefined();
  });

  function signin(email: string, suppliedPassword = password) {
    return request("/api/auth/sign-in/email", { body: { email, password: suppliedPassword } });
  }

  function messageLink(email: string, subject: string) {
    const mail = inbox.messages.findLast((item) => item.to === email && item.subject === subject);
    if (!mail) throw new Error("Expected local mail receipt");
    // Verification explains itself and leaves the link alone on its line.
    if (subject.startsWith("Verify")) expect(mail.text).toMatch(/^[^\n]+email[^\n]+\n\nhttps?:\/\/\S+\n?$/);
    return mailedLink(mail.text);
  }

  async function verify(email: string) {
    expect((await request("/api/auth/send-verification-email", { body: { email, callbackURL: "/sign-in" } })).status).toBe(200);
    const link = messageLink(email, "Verify your Folkstead email");
    const response = await request(link.pathname + link.search);
    expect([200, 302]).toContain(response.status);
  }

  function cookie(response: Response) {
    const sessionCookie = response.headers.getSetCookie().find((value) => value.startsWith("better-auth.session_token="));
    if (!sessionCookie) throw new Error("Expected a session cookie");
    return sessionCookie.split(";", 1).join("");
  }

  async function authenticated(email: string) {
    expect((await signup(email)).status).toBe(200);
    await verify(email);
    const response = await signin(email);
    expect(response.status).toBe(200);
    return cookie(response);
  }

  it("registers, requires verification, rejects a wrong password, and grants an HttpOnly session", async () => {
    const email = "owner@example.test";
    expect((await request("/api/session")).status).toBe(401);
    const registration = await signup(email);
    expect(registration.status).toBe(200);
    expect(registration.headers.get("set-cookie")).toBeNull();
    expect((await signin(email)).status).toBe(403);
    await verify(email);
    expect((await signin(email, "incorrect-password")).status).toBe(401);
    const signedIn = await signin(email);
    expect(signedIn.status).toBe(200);
    expect(signedIn.headers.get("set-cookie")).toMatch(/HttpOnly/);
    expect(signedIn.headers.get("set-cookie")).toMatch(/SameSite=Lax/);
    expect(signedIn.headers.get("set-cookie")).not.toMatch(/; Secure/);
    const me = await request("/api/session", { cookie: cookie(signedIn) });
    expect(me.status).toBe(200);
    expect(await me.json()).toEqual({ id: me.headers.get("x-folkstead-account"), email });
  });

  it("rejects a foreign origin, deletes the session on sign-out, and observes revocation from storage", async () => {
    const email = "logout@example.test";
    const first = await authenticated(email);
    const rejected = await request("/api/auth/sign-out", { body: {}, cookie: first, from: "https://elsewhere.example.test" });
    expect(rejected.status).toBe(403);
    expect((await request("/api/session", { cookie: first })).status).toBe(200);
    expect((await request("/api/auth/sign-out", { body: {}, cookie: first })).status).toBe(200);
    expect((await request("/api/session", { cookie: first })).status).toBe(401);

    const second = cookie(await signin(email));
    const account = runtime.db.select().from(user).where(eq(user.email, email)).get();
    if (!account) throw new Error("Expected fixture account");
    runtime.db.delete(session).where(eq(session.userId, account.id)).run();
    expect((await request("/api/session", { cookie: second })).status).toBe(401);
  });

  it("blocks existing application and authentication sessions after platform suspension", async () => {
    const activeEmail = "active-during-suspension@example.test";
    const active = await authenticated(activeEmail);
    const email = "suspended@example.test";
    const signedIn = await authenticated(email);
    runtime.db.update(user).set({ status: "suspended" }).where(eq(user.email, email)).run();
    expect((await request("/api/session", { cookie: signedIn })).status).toBe(401);
    expect((await signin(email)).status).toBe(401);
    expect((await request("/api/auth/get-session", { cookie: signedIn })).status).toBe(401);
    const update = await request("/api/auth/update-user", { cookie: signedIn, body: { name: "Changed while suspended" } });
    expect(update.status).toBe(401);
    const current = await request("/api/auth/get-session", { cookie: active });
    expect(current.status).toBe(200);
    expect(await current.json()).toHaveProperty("user.email", activeEmail);
    expect((await request("/api/auth/request-password-reset", { cookie: signedIn, body: { email } })).status).toBe(200);
    expect((await request("/api/auth/sign-out", { cookie: signedIn, body: {} })).status).toBe(200);
  });

  it("keeps recovery responses identical and allows a retry following mail failure", async () => {
    const email = "delivery@example.test";
    await authenticated(email);
    const recover = (requestedEmail: string) => request("/api/auth/request-password-reset", {
      body: { email: requestedEmail, redirectTo: "/reset-password" },
    });
    const unknown = await recover("nobody@example.test");
    const publicResponse: unknown = await unknown.json();
    expect(unknown.status).toBe(200);
    failMail = true;
    try {
      const rejected = await recover(email);
      expect(rejected.status).toBe(200);
      expect(await rejected.json()).toEqual(publicResponse);
      await runtime.flushMail();
      expect(inbox.messages.some((mail) => mail.to === email && mail.subject.includes("Reset"))).toBe(false);
    } finally {
      failMail = false;
    }
    const retry = await recover(email);
    expect(retry.status).toBe(200);
    expect(await retry.json()).toEqual(publicResponse);
    await runtime.flushMail();
    expect(messageLink(email, "Reset your Folkstead password").pathname).toMatch(/^\/api\/auth\/reset-password\//);
  });

  it("lets the client detect a verification delivery outage and resend without signing up again", async () => {
    const email = "new-signup@example.test";
    const attemptsBeforeSignup = verificationAttempts;
    const send = () => request("/api/auth/send-verification-email", { body: { email, callbackURL: "/sign-in" } });

    failMail = true;
    try {
      expect((await signup(email)).status).toBe(200);
      const resume = runtime.db.select().from(user).where(eq(user.email, email)).get();
      expect(resume?.emailVerified).toBe(false);
      expect(verificationAttempts).toBe(attemptsBeforeSignup);
      const failed = await send();
      expect(failed.status).toBe(503);
      expect(await failed.json()).toHaveProperty("code", "VERIFICATION_DELIVERY_FAILED");
    } finally {
      failMail = false;
    }
    expect((await send()).status).toBe(200);
    const verification = messageLink(email, "Verify your Folkstead email");
    expect((await request(verification.pathname + verification.search)).status).toBe(302);
    expect((await signin(email)).status).toBe(200);
  });

  it("responds to password recovery before the blocked transport can complete", async () => {
    const email = "paused-recovery@example.test";
    await authenticated(email);
    const release = Promise.withResolvers<void>();
    pausedRecovery = release.promise;
    try {
      const result = await request("/api/auth/request-password-reset", {
        body: { email, redirectTo: "/reset-password" },
        signal: AbortSignal.timeout(2_500),
      });
      expect(result.status).toBe(200);
      expect(inbox.messages.some((item) => item.to === email && item.subject.includes("Reset"))).toBe(false);
    } finally {
      pausedRecovery = undefined;
      release.resolve();
      await runtime.flushMail();
    }
  });

  it("rejects expired and used reset tokens and revokes old sessions after resetting", async () => {
    const email = "reset@example.test";
    const signedIn = await authenticated(email);
    async function recoverToken() {
      const response = await request("/api/auth/request-password-reset", { body: { email, redirectTo: "/reset-password" } });
      expect(response.status).toBe(200);
      await runtime.flushMail();
      const link = messageLink(email, "Reset your Folkstead password");
      const token = link.pathname.split("/").at(-1);
      if (!token) throw new Error("Expected a reset token");
      return token;
    }
    const newPassword = "replaced-test-password";
    const reset = (token: string) => request("/api/auth/reset-password", { body: { token, newPassword } });
    const expiredToken = await recoverToken();
    runtime.db.update(verification).set({ expiresAt: new Date(0) })
      .where(eq(verification.identifier, "reset-password:" + expiredToken)).run();
    expect((await reset(expiredToken)).status).toBe(400);
    const token = await recoverToken();
    expect((await reset(token)).status).toBe(200);
    expect((await reset(token)).status).toBe(400);
    expect((await request("/api/session", { cookie: signedIn })).status).toBe(401);
    expect((await signin(email, newPassword)).status).toBe(200);
  });
});
