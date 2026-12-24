import { createHash, randomBytes } from "node:crypto";
import type { BetterAuthPlugin } from "better-auth";
import { createAuthMiddleware } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { verifyJWT } from "better-auth/crypto";
import { and, eq, like, lte } from "drizzle-orm";
import { z } from "zod";
import { findActivePlatformAccount } from "#platform/api";
import { user } from "#platform/api/schema";
import { invitationReturn } from "../../../../libs/contracts/src/account.js";
import type { AppDatabase } from "../db/database.js";
import { account, verification } from "../db/schema/auth.js";

/*
 * Continues an invitation signup to Join after its email is verified. Better Auth's autoSignInAfterVerification
 * stays off: it signs in whichever browser opens the link and replaces a different session. Here the signup leaves
 * a secret in the browser that made the account, and only that browser, opening the link that first verifies the
 * account, is signed in. Verification grants no community access; Join checks everything again.
 */

const recordPrefix = "signup-continuation:";
const cookieName = "signup_continuation";
// The lifetime of the verification link sent at signup.
const lifetimeSeconds = 60 * 60;

const signupBody = z.object({ email: z.string(), callbackURL: z.string() });
const signupResult = z.object({ user: z.object({ id: z.string() }) });
const linkToken = z.object({ token: z.string() });
// An address-change link carries `updateTo`; only the link for the address given at signup continues it.
const signupClaims = z.object({ updateTo: z.never().optional() });
const proofSchema = z.object({ secret: z.string(), password: z.string(), next: z.string().regex(invitationReturn) });

const digest = (value: string) => createHash("sha256").update(value).digest("hex");

/** The invitation a signup asked to come back to, from the sign-in callback the sign-up page builds. */
function invitationFrom(callbackURL: string) {
  const query = /^\/sign-in\?(.*)$/.exec(callbackURL)?.[1];
  const next = new URLSearchParams(query).get("next");
  return next !== null && invitationReturn.test(next) ? next : undefined;
}

export function signupContinuation(db: AppDatabase) {
  // The request in which Better Auth moved an account from unverified to verified, and that account.
  const verifying = new WeakMap<Request, string>();

  function passwordDigest(accountId: string) {
    const found = db.select({ password: account.password }).from(account)
      .where(and(eq(account.userId, accountId), eq(account.providerId, "credential"))).get();
    return found?.password ? digest(found.password) : undefined;
  }

  const recordFor = (accountId: string) => eq(verification.identifier, recordPrefix + accountId);

  function readProof(reader: Pick<AppDatabase, "select">, accountId: string) {
    const found = reader.select().from(verification).where(recordFor(accountId)).get();
    if (!found || found.expiresAt <= new Date()) return undefined;
    return proofSchema.safeParse(JSON.parse(found.value)).data;
  }

  /** Reads and removes in one transaction, so one proof signs in at most once. */
  function takeProof(accountId: string) {
    return db.transaction((tx) => {
      const proof = readProof(tx, accountId);
      tx.delete(verification).where(recordFor(accountId)).run();
      return proof;
    }, { behavior: "immediate" });
  }

  function saveProof(accountId: string, secret: string, next: string) {
    const password = passwordDigest(accountId);
    if (!password) return;
    const now = new Date();
    db.delete(verification).where(and(like(verification.identifier, recordPrefix + "%"), lte(verification.expiresAt, now))).run();
    db.insert(verification).values({
      id: randomBytes(16).toString("hex"), identifier: recordPrefix + accountId,
      value: JSON.stringify({ secret: digest(secret), password, next }),
      createdAt: now, updatedAt: now, expiresAt: new Date(now.getTime() + lifetimeSeconds * 1_000),
    }).run();
  }

  /** Hands the browser that made an account a new secret for it, keeping its expiry and where it returns to. */
  function renewProof(email: string, held: string, secret: string) {
    db.transaction((tx) => {
      const existing = tx.select({ id: user.id }).from(user).where(eq(user.email, email)).get();
      const proof = existing && readProof(tx, existing.id);
      if (!existing || proof?.secret !== digest(held)) return;
      tx.update(verification).set({ value: JSON.stringify({ ...proof, secret: digest(secret) }), updatedAt: new Date() })
        .where(recordFor(existing.id)).run();
    }, { behavior: "immediate" });
  }

  type HookContext = Parameters<Parameters<typeof createAuthMiddleware>[0]>[0];

  function browserCookie(ctx: HookContext) {
    const { name, attributes } = ctx.context.createAuthCookie(cookieName, { maxAge: lifetimeSeconds, path: "/api/auth" });
    const held = ctx.getCookie(name);
    return {
      held: held === null || held === "" ? undefined : held,
      set: (secret: string) => { ctx.setCookie(name, secret, attributes); },
      forget: () => { if (held) ctx.setCookie(name, "", { ...attributes, maxAge: 0 }); },
    };
  }

  const plugin = {
    id: "folkstead-signup-continuation",
    hooks: {
      after: [{
        matcher: (ctx) => ctx.path === "/sign-up/email",
        handler: createAuthMiddleware((ctx) => {
          const result = signupResult.safeParse(ctx.context.returned);
          const body = signupBody.safeParse(ctx.body);
          if (!result.success || !body.success) return Promise.resolve();
          const cookie = browserCookie(ctx);
          const next = invitationFrom(body.data.callbackURL);
          if (!next) {
            cookie.forget();
            return Promise.resolve();
          }
          // A signup for an address that already has an account returns an invented user. Every invitation signup gets
          // a new cookie of the same shape, so the response says nothing about whether the address was taken.
          const created = db.select({ id: user.id }).from(user).where(eq(user.id, result.data.user.id)).get();
          const secret = randomBytes(32).toString("base64url");
          if (created) saveProof(created.id, secret, next);
          // This browser made that account itself and submitted the form again.
          else if (cookie.held) renewProof(body.data.email.toLowerCase(), cookie.held, secret);
          cookie.set(secret);
          return Promise.resolve();
        }),
      }, {
        matcher: (ctx) => ctx.path === "/verify-email",
        handler: createAuthMiddleware(async (ctx) => {
          const accountId = ctx.request && verifying.get(ctx.request);
          const link = linkToken.safeParse(ctx.query);
          if (!accountId || !link.success) return;
          if (!signupClaims.safeParse(await verifyJWT<unknown>(link.data.token, ctx.context.secret)).success) return;
          // The first verification ends the continuation, wherever the link was opened.
          const proof = takeProof(accountId);
          const cookie = browserCookie(ctx);
          if (!proof || !cookie.held || proof.secret !== digest(cookie.held)) return;
          cookie.forget();
          if (!findActivePlatformAccount(db, accountId) || passwordDigest(accountId) !== proof.password) return;
          // Never replace a session the browser already has.
          const token = await ctx.getSignedCookie(ctx.context.authCookies.sessionToken.name, ctx.context.secret);
          const current = token ? await ctx.context.internalAdapter.findSession(token) : null;
          if (current && current.session.expiresAt > new Date()) return;
          const found = await ctx.context.internalAdapter.findUserById(accountId);
          if (!found) return;
          const session = await ctx.context.internalAdapter.createSession(accountId);
          if (!session) return;
          // A password reset can commit while this request creates the session.
          if (passwordDigest(accountId) !== proof.password) {
            await ctx.context.internalAdapter.deleteSession(session.token);
            return;
          }
          await setSessionCookie(ctx, { session, user: found });
          throw ctx.redirect(proof.next);
        }),
      }, {
        // Signing in or out after the signup drops the proof, so an earlier link cannot sign anyone back in.
        matcher: (ctx) => ctx.path !== "/verify-email",
        handler: createAuthMiddleware((ctx) => {
          if (ctx.path === "/sign-out" || ctx.context.newSession) browserCookie(ctx).forget();
          return Promise.resolve();
        }),
      }],
    },
  } satisfies BetterAuthPlugin;

  return {
    plugin,
    verified(accountId: string, request: Request | undefined) {
      if (request) verifying.set(request, accountId);
    },
  };
}
