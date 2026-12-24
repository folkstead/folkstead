import { randomUUID } from "node:crypto";
import { createEmailVerificationToken } from "better-auth/api";
import { eq, like } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { generatedInvitationSchema } from "#invitations/contracts";
import { mailedLink } from "#platform/api-testing";
import { community, user } from "#platform/api/schema";
import { session, verification } from "../db/schema.js";
import { createCommunity, createPerson } from "../testing/community-world.js";
import type { Person } from "../testing/community-world.js";
import { openTestApp } from "../testing/test-app.js";
import type { TestApp } from "../testing/test-app.js";

const password = "long-test-password";
const continuationName = "better-auth.signup_continuation";
const sessionName = "better-auth.session_token";

/** The first set-cookie header for a name, whole, so a test can read its flags. */
function setCookie(response: Response, name: string) {
  return response.headers.getSetCookie().find((value) => value.startsWith(name + "="));
}

/** The `name=value` pair a browser would send back, or undefined when the response sets no usable value. */
function cookieFrom(response: Response, name: string) {
  const pair = setCookie(response, name)?.split(";", 1)[0];
  return pair && pair !== name + "=" ? pair : undefined;
}

function required(value: string | undefined) {
  if (value === undefined) throw new Error("Expected a value");
  return value;
}

describe("continuing to Join after verification", () => {
  let app: TestApp;
  let owner: Person;
  let communityId: string;

  beforeAll(async () => {
    app = await openTestApp();
    owner = await createPerson(app, "owner@example.test");
    communityId = await createCommunity(app, owner, "Continuation Garden");
  });

  afterAll(async () => { await app?.close(); });

  async function invite(email: string) {
    const response = await app.request(`/api/communities/${communityId}/invitations/generate`, { cookie: owner.cookie, json: { email } });
    expect(response.status).toBe(201);
    const { url, invitation } = generatedInvitationSchema.parse(await response.json());
    return { path: new URL(url).pathname, id: invitation.id };
  }

  const address = () => randomUUID() + "@example.test";
  const signInReturn = (next?: string) => next === undefined ? "/sign-in" : "/sign-in?next=" + encodeURIComponent(next);

  /** Signs up as a browser holding `cookie`, and returns the continuation cookie it is left with. */
  async function signUp(email: string, next?: string, cookie?: string, chosen = password) {
    const response = await app.request("/api/auth/sign-up/email", {
      ...(cookie ? { cookie } : {}),
      json: { email, password: chosen, name: "Invited person", ageConfirmed: true, callbackURL: signInReturn(next) },
    });
    expect(response.status).toBe(200);
    expect(setCookie(response, sessionName)).toBeUndefined();
    return { response, proof: cookieFrom(response, continuationName) };
  }

  async function mailLink(email: string, callbackURL: string) {
    expect((await app.request("/api/auth/send-verification-email", { json: { email, callbackURL } })).status).toBe(200);
    const mail = app.inbox.messages.findLast((item) => item.to === email && item.subject === "Verify your Folkstead email");
    if (!mail) throw new Error("Expected a verification email");
    return mailedLink(mail.text);
  }

  const open = (link: URL, cookie?: string) => app.request(link.pathname + link.search, { redirect: "manual", ...(cookie ? { cookie } : {}) });

  function accountId(email: string) {
    const found = app.db.select({ id: user.id }).from(user).where(eq(user.email, email)).get();
    if (!found) throw new Error("Expected an account");
    return found.id;
  }

  const recordOf = (email: string) => app.db.select().from(verification)
    .where(eq(verification.identifier, "signup-continuation:" + accountId(email))).get();

  /** The bearer token in an invitation path, which the database otherwise holds only as a hash. */
  const tokenIn = (path: string) => required(path.split("/").at(-1));

  const sessionsFor = (email: string) => app.db.select().from(session).where(eq(session.userId, accountId(email))).all().length;

  /** An invited person who signed up in one browser and has the verification email. */
  async function invited() {
    const email = address();
    const invitation = await invite(email);
    const { proof } = await signUp(email, invitation.path);
    const link = await mailLink(email, signInReturn(invitation.path));
    return { email, invitation, proof: required(proof), link };
  }

  function expectNoSession(response: Response, email: string, next: string) {
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(signInReturn(next));
    expect(cookieFrom(response, sessionName)).toBeUndefined();
    expect(sessionsFor(email)).toBe(0);
  }

  it("signs the initiating browser in at Join without granting community access", async () => {
    const { email, invitation, proof, link } = await invited();
    const response = await open(link, proof);
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(invitation.path);
    expect(setCookie(response, sessionName)).toMatch(/HttpOnly/);
    expect(setCookie(response, continuationName)).toMatch(/Max-Age=0/);
    const signedIn = required(cookieFrom(response, sessionName));
    const current = await app.request("/api/session", { cookie: signedIn });
    expect(await current.json()).toEqual({ id: accountId(email), email });
    expect(await (await app.request("/api/me/communities", { cookie: signedIn })).json()).toEqual([]);
    expect((await app.request("/api/communities/" + communityId, { cookie: signedIn })).status).toBe(404);
    expect((await app.request("/api" + invitation.path, { cookie: signedIn })).status).toBe(200);
  });

  it("keeps the continuation cookie private to the browser's sign-in requests", async () => {
    const email = address();
    const { response } = await signUp(email, (await invite(email)).path);
    const header = required(setCookie(response, continuationName));
    expect(header).toMatch(/^better-auth\.signup_continuation=[A-Za-z0-9_-]{43};/);
    expect(header).toMatch(/HttpOnly/);
    expect(header).toMatch(/SameSite=Lax/);
    expect(header).toMatch(/Path=\/api\/auth/);
    expect(header).toMatch(/Max-Age=3600/);
    const stored = app.db.select().from(verification).where(like(verification.identifier, "signup-continuation:%")).all();
    expect(JSON.stringify(stored)).not.toContain(required(cookieFrom(response, continuationName)).split("=")[1]);
  });

  it("asks another device to sign in, and the first browser cannot reuse that link", async () => {
    const { email, invitation, proof, link } = await invited();
    expectNoSession(await open(link), email, invitation.path);
    expectNoSession(await open(link, proof), email, invitation.path);
  });

  it("does not sign in again when the link is replayed", async () => {
    const { email, invitation, proof, link } = await invited();
    expect((await open(link, proof)).headers.get("location")).toBe(invitation.path);
    const replay = await open(link, proof);
    expect(replay.headers.get("location")).toBe(signInReturn(invitation.path));
    expect(cookieFrom(replay, sessionName)).toBeUndefined();
    expect(sessionsFor(email)).toBe(1);
  });

  it("creates one session when the same link is opened twice at once", async () => {
    const { email, proof, link } = await invited();
    const responses = await Promise.all([open(link, proof), open(link, proof)]);
    expect(responses.filter((response) => cookieFrom(response, sessionName))).toHaveLength(1);
    expect(sessionsFor(email)).toBe(1);
  });

  it("asks for sign-in once the proof has expired", async () => {
    const { email, invitation, proof, link } = await invited();
    app.db.update(verification).set({ expiresAt: new Date(0) })
      .where(eq(verification.identifier, "signup-continuation:" + accountId(email))).run();
    expectNoSession(await open(link, proof), email, invitation.path);
  });

  it("never replaces a different signed-in account", async () => {
    const { email, invitation, proof, link } = await invited();
    const other = await createPerson(app, address());
    const response = await open(link, proof + "; " + other.cookie);
    expectNoSession(response, email, invitation.path);
    expect(await (await app.request("/api/session", { cookie: other.cookie })).json()).toMatchObject({ id: other.accountId });
  });

  it("forgets the proof when the browser signs in or out before the link is opened", async () => {
    const other = address();
    await createPerson(app, other);

    const afterSignIn = await invited();
    const signedIn = await app.request("/api/auth/sign-in/email", { cookie: afterSignIn.proof, json: { email: other, password } });
    expect(signedIn.status).toBe(200);
    expect(setCookie(signedIn, continuationName)).toMatch(/Max-Age=0/);

    const afterSignOut = await invited();
    const signedOut = await app.request("/api/auth/sign-out", { cookie: afterSignOut.proof, json: {} });
    expect(signedOut.status).toBe(200);
    expect(setCookie(signedOut, continuationName)).toMatch(/Max-Age=0/);
  });

  it("keeps the proof after a sign-in attempt that fails because the email is unverified", async () => {
    const { email, invitation, proof, link } = await invited();
    const refused = await app.request("/api/auth/sign-in/email", { cookie: proof, json: { email, password } });
    expect(refused.status).toBe(403);
    expect(setCookie(refused, continuationName)).toBeUndefined();
    expect((await open(link, proof)).headers.get("location")).toBe(invitation.path);
  });

  it("returns to the signup's invitation after a resend, whatever the new link asks for", async () => {
    const { email, invitation, proof, link } = await invited();
    const resent = await mailLink(email, "/sign-in");
    const response = await open(resent, proof);
    expect(response.headers.get("location")).toBe(invitation.path);
    expect(cookieFrom(response, sessionName)).toBeDefined();
    const older = await open(link, proof);
    expect(cookieFrom(older, sessionName)).toBeUndefined();
    expect(sessionsFor(email)).toBe(1);
  });

  it("gives a second signup for the same address the same response and no way in", async () => {
    const email = address();
    const invitation = await invite(email);
    const first = await signUp(email, invitation.path);
    const second = await signUp(email, invitation.path);
    const shape = (response: Response) => required(setCookie(response, continuationName)).replace(/=[A-Za-z0-9_-]{43};/, "=…;");
    expect(shape(second.response)).toBe(shape(first.response));
    expect(second.proof).not.toBe(first.proof);
    // The address's owner, in their own browser, verifies without entering the account someone else started.
    expectNoSession(await open(await mailLink(email, signInReturn(invitation.path)), second.proof), email, invitation.path);
  });

  it("keeps continuation when the initiating browser submits the same address again", async () => {
    const { email, invitation, proof, link } = await invited();
    // A new value every time, as for an address that was already taken, so a repeat discloses nothing.
    const again = required((await signUp(email, invitation.path, proof)).proof);
    expect(again).not.toBe(proof);
    expect((await open(link, again)).headers.get("location")).toBe(invitation.path);
  });

  it("never writes the invitation token to the database, at signup or on a repeat", async () => {
    const { email, invitation, proof } = await invited();
    expect(JSON.stringify(recordOf(email))).not.toContain(tokenIn(invitation.path));
    const before = recordOf(email)?.value;
    await signUp(email, invitation.path, proof);
    expect(recordOf(email)?.value).not.toBe(before);
    expect(JSON.stringify(recordOf(email))).not.toContain(tokenIn(invitation.path));
  });

  // On a shared browser, whoever signed an address up first must not get its owner signed in to their password.
  it("drops the continuation when a repeat signup brings a different password", async () => {
    const { email, invitation, proof, link } = await invited();
    const before = recordOf(email)?.value;
    const again = required((await signUp(email, invitation.path, proof, "someone-elses-password")).proof);
    expect(again).not.toBe(proof);
    expect(recordOf(email)?.value).toBe(before);
    expectNoSession(await open(link, again), email, invitation.path);
  });

  it("drops the continuation when a repeat signup asks for a different invitation", async () => {
    const { email, invitation, proof, link } = await invited();
    const before = recordOf(email)?.value;
    const elsewhere = await invite(address());
    const again = required((await signUp(email, elsewhere.path, proof)).proof);
    expect(recordOf(email)?.value).toBe(before);
    expectNoSession(await open(link, again), email, invitation.path);
  });

  it("forgets the proof on a signup that names no page to return to", async () => {
    const { proof } = await invited();
    const response = await app.request("/api/auth/sign-up/email", {
      cookie: proof, json: { email: address(), password, name: "Another person", ageConfirmed: true },
    });
    expect(response.status).toBe(200);
    expect(setCookie(response, continuationName)).toMatch(/Max-Age=0/);
  });

  it("continues only the latest signup after a wrong address is corrected", async () => {
    const email = address();
    const invitation = await invite(email);
    const mistyped = address();
    const typo = await signUp(mistyped, invitation.path);
    const corrected = await signUp(email, invitation.path, required(typo.proof));
    const proof = required(corrected.proof);
    expectNoSession(await open(await mailLink(mistyped, signInReturn(invitation.path)), proof), mistyped, invitation.path);
    expect((await open(await mailLink(email, signInReturn(invitation.path)), proof)).headers.get("location")).toBe(invitation.path);
  });

  it("offers no continuation outside an invitation signup", async () => {
    for (const next of [undefined, "/account/setup", "//elsewhere.example/invitations/token", "/invitations/../communities", "/invitations/token?extra=1"]) {
      const email = address();
      const { proof } = await signUp(email, next);
      expect(proof, String(next)).toBeUndefined();
      const response = await open(await mailLink(email, "/sign-in"));
      expect(cookieFrom(response, sessionName)).toBeUndefined();
    }
  });

  it("does not sign in after the password is reset, and recovery never signs in", async () => {
    const { email, invitation, proof, link } = await invited();
    expect((await app.request("/api/auth/request-password-reset", { json: { email, redirectTo: "/reset-password" } })).status).toBe(200);
    await expect.poll(() => app.inbox.messages.some((mail) => mail.to === email && mail.subject.includes("Reset"))).toBe(true);
    const mail = app.inbox.messages.findLast((item) => item.to === email && item.subject.includes("Reset"));
    const recovery = mailedLink(required(mail?.text));
    const landed = await open(recovery, proof);
    expect(cookieFrom(landed, sessionName)).toBeUndefined();
    const reset = await app.request("/api/auth/reset-password", { cookie: proof, json: { token: recovery.pathname.split("/").at(-1), newPassword: "replaced-test-password" } });
    expect(reset.status).toBe(200);
    expect(cookieFrom(reset, sessionName)).toBeUndefined();
    expectNoSession(await open(link, proof), email, invitation.path);
  });

  it("does not sign in from an address-change link", async () => {
    const { email, proof } = await invited();
    app.db.update(user).set({ emailVerified: true }).where(eq(user.email, email)).run();
    const id = accountId(email);
    const context = await app.auth().$context;
    const token = await createEmailVerificationToken(context.secret, email, "changed-" + email, undefined, { userId: id, requestType: "change-email-verification" });
    const response = await app.request("/api/auth/verify-email?token=" + token + "&callbackURL=%2Fsign-in", { cookie: proof, redirect: "manual" });
    expect(cookieFrom(response, sessionName)).toBeUndefined();
    expect(app.db.select().from(session).where(eq(session.userId, id)).all()).toHaveLength(0);
  });

  it("gives a suspended account no session", async () => {
    const { email, invitation, proof, link } = await invited();
    app.db.update(user).set({ status: "suspended" }).where(eq(user.email, email)).run();
    expectNoSession(await open(link, proof), email, invitation.path);
  });

  it("leaves a revoked invitation unavailable at Join", async () => {
    const { invitation, proof, link } = await invited();
    expect((await app.request(`/api/communities/${communityId}/invitations/${invitation.id}`, { method: "DELETE", cookie: owner.cookie })).status).toBe(204);
    const signedIn = required(cookieFrom(await open(link, proof), sessionName));
    expect((await app.request("/api" + invitation.path, { cookie: signedIn })).status).toBe(404);
  });

  it("requires the current guidelines at Join", async () => {
    const { proof, invitation, link } = await invited();
    const signedIn = required(cookieFrom(await open(link, proof), sessionName));
    app.db.update(community).set({ guidelines: "Ask before sharing a story." }).where(eq(community.id, communityId)).run();
    const stale = await app.request("/api" + invitation.path + "/accept", { cookie: signedIn, json: { displayName: "Jamie", guidelinesAccepted: true, guidelines: "Be kind" } });
    expect(await stale.json()).toMatchObject({ code: "INVITATION_GUIDELINES_CHANGED" });
    const joined = await app.request("/api" + invitation.path + "/accept", { cookie: signedIn, json: { displayName: "Jamie", guidelinesAccepted: true, guidelines: "Ask before sharing a story." } });
    expect(joined.status).toBe(201);
  });
});

describe("expired continuation records", () => {
  let app: TestApp;

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    app = await openTestApp();
  });
  afterAll(async () => {
    await app?.close();
    vi.useRealTimers();
  });

  it("are removed by the hourly cleanup, leaving live ones", () => {
    const record = (identifier: string, expiresAt: Date) => ({ id: randomUUID(), identifier, value: "{}", expiresAt, createdAt: new Date(), updatedAt: new Date() });
    app.db.insert(verification).values([
      record("signup-continuation:gone", new Date(0)),
      record("signup-continuation:live", new Date(Date.now() + 60_000)),
      record("another-purpose:gone", new Date(0)),
    ]).run();
    vi.advanceTimersByTime(60 * 60 * 1_000);
    expect(app.db.select({ identifier: verification.identifier }).from(verification).all().map((row) => row.identifier).sort())
      .toEqual(["another-purpose:gone", "signup-continuation:live"]);
  });
});

describe("the continuation cookie in production", () => {
  let app: TestApp;

  beforeAll(async () => { app = await openTestApp({ local: false }); });
  afterAll(async () => { await app?.close(); });

  it("is Secure and carries the secure prefix", async () => {
    const response = await app.request("/api/auth/sign-up/email", {
      json: { email: "secure@example.test", password, name: "Invited person", ageConfirmed: true, callbackURL: "/sign-in?next=%2Finvitations%2Ftoken" },
    });
    expect(response.status).toBe(200);
    expect(setCookie(response, "__Secure-" + continuationName)).toMatch(/; Secure/);
  });
});
