import { createHash, randomUUID } from "node:crypto";
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthEndpoint, sensitiveSessionMiddleware } from "better-auth/api";
import { deleteSessionCookie, setSessionCookie } from "better-auth/cookies";
import { symmetricDecodeJWT, symmetricEncodeJWT } from "better-auth/crypto";
import { and, eq, gt } from "drizzle-orm";
import { z } from "zod";
import { contactEmailSchema, usernameSchema } from "#contracts/account";
import { activePlatformAccount, findActivePlatformAccount } from "#platform/api";
import type { MailService } from "#platform/api";
import { user } from "#platform/api/schema";
import type { AppConfig } from "../config.js";
import type { AppDatabase } from "../db/database.js";
import { account, verification } from "../db/schema/auth.js";
import { deletionPassword, invalidDeletionProof } from "./account-deletion.js";
import type { AccountDeletion } from "./account-deletion.js";

const passwordSchema = z.string().min(1).max(128);
const emailTokenPurpose = "folkstead-contact-email";
const emailTokenSeconds = 30 * 60;
const emailProofSchema = z.object({ accountId: z.string(), email: contactEmailSchema, nonce: z.uuid() });

function noSignIn() {
  return new APIError("UNAUTHORIZED", { code: "INVALID_USERNAME_OR_PASSWORD", message: "Invalid username or password." });
}

function emailLinkUnavailable() {
  return new APIError("BAD_REQUEST", { code: "EMAIL_LINK_UNAVAILABLE", message: "Request a new verification link." });
}

function emailConflict() {
  return new APIError("CONFLICT", { code: "EMAIL_ALREADY_REGISTERED", message: "Use a different email address." });
}

function emailTokenHash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function signInMethods(db: AppDatabase, config: AppConfig, mail: MailService, deletion: AccountDeletion, sweepDeletedPhotos: () => Promise<unknown>) {
  function activeCredentials(selector: ReturnType<typeof eq>) {
    return db.select({ id: user.id, passwordHash: account.password }).from(user).innerJoin(account, and(
      eq(account.userId, user.id), eq(account.accountId, user.id), eq(account.providerId, "credential"),
    )).where(and(activePlatformAccount(), selector)).get();
  }

  return {
    id: "folkstead-sign-in-methods",
    rateLimit: [
      { pathMatcher: (path) => path === "/sign-in/username", window: 60, max: 10 },
      { pathMatcher: (path) => path === "/delete-my-account", window: 60, max: 10 },
      { pathMatcher: (path) => path === "/request-contact-email" || path === "/set-username", window: 60, max: 5 },
    ],
    endpoints: {
      accountDeletionOptions: createAuthEndpoint("/delete-my-account", {
        method: "GET", use: [sensitiveSessionMiddleware],
      }, (ctx) => ctx.json(deletion.options(ctx.context.session.user.id))),

      deleteMyAccount: createAuthEndpoint("/delete-my-account", {
        method: "POST", use: [sensitiveSessionMiddleware],
        body: z.strictObject({ password: passwordSchema }),
      }, async (ctx) => {
        const { user: current, session } = ctx.context.session;
        const passwordHash = deletionPassword(db, current.id);
        if (!passwordHash || !await ctx.context.password.verify({ hash: passwordHash, password: ctx.body.password })) throw invalidDeletionProof();
        deletion.delete(current.id, session.id, { passwordHash });
        deleteSessionCookie(ctx);
        await sweepDeletedPhotos();
        return ctx.json({ status: true as const });
      }),

      signInUsername: createAuthEndpoint("/sign-in/username", {
        method: "POST", body: z.strictObject({ username: z.string().max(128), password: passwordSchema }),
      }, async (ctx) => {
        const { password } = ctx.body;
        const parsed = usernameSchema.safeParse(ctx.body.username);
        const found = parsed.success ? activeCredentials(eq(user.username, parsed.data)) : undefined;
        if (!found?.passwordHash) {
          await ctx.context.password.hash(password);
          throw noSignIn();
        }
        if (!await ctx.context.password.verify({ hash: found.passwordHash, password })) throw noSignIn();
        const latest = activeCredentials(eq(user.id, found.id));
        if (latest?.passwordHash !== found.passwordHash) throw noSignIn();
        const current = await ctx.context.internalAdapter.findUserById(found.id);
        if (!current) throw noSignIn();
        const session = await ctx.context.internalAdapter.createSession(found.id);
        if (!session) throw noSignIn();
        // A password reset can commit while this request creates a session with the old password.
        if (activeCredentials(eq(user.id, found.id))?.passwordHash !== found.passwordHash) {
          await ctx.context.internalAdapter.deleteSession(session.token);
          throw noSignIn();
        }
        await setSessionCookie(ctx, { session, user: current });
        return ctx.json({ status: true as const });
      }),

      signInSettings: createAuthEndpoint("/sign-in-settings", {
        method: "GET", use: [sensitiveSessionMiddleware],
      }, (ctx) => {
        const id = ctx.context.session.user.id;
        const current = findActivePlatformAccount(db, id);
        if (!current) throw noSignIn();
        const profile = db.select({ username: user.username }).from(user).where(eq(user.id, id)).get();
        return ctx.json({ username: profile?.username ?? null, email: current.email });
      }),

      setUsername: createAuthEndpoint("/set-username", {
        method: "POST", use: [sensitiveSessionMiddleware],
        body: z.strictObject({ username: usernameSchema, password: passwordSchema }),
      }, async (ctx) => {
        const id = ctx.context.session.user.id;
        const { username, password } = ctx.body;
        const found = activeCredentials(eq(user.id, id));
        if (!found?.passwordHash || !await ctx.context.password.verify({ hash: found.passwordHash, password })) throw noSignIn();
        return db.transaction((tx) => {
          const current = tx.select().from(user).where(and(eq(user.id, id), activePlatformAccount())).get();
          if (!current?.emailVerified || activeCredentials(eq(user.id, id))?.passwordHash !== found.passwordHash) throw noSignIn();
          if (current.username === username) return ctx.json({ status: true as const });
          if (current.username !== null) throw new APIError("CONFLICT", { code: "USERNAME_ALREADY_SET", message: "A username is already set." });
          if (tx.select({ id: user.id }).from(user).where(eq(user.username, username)).get()) {
            throw new APIError("CONFLICT", { code: "USERNAME_TAKEN", message: "Choose another username." });
          }
          tx.update(user).set({ username, updatedAt: new Date() }).where(eq(user.id, id)).run();
          return ctx.json({ status: true as const });
        }, { behavior: "immediate" });
      }),

      requestContactEmail: createAuthEndpoint("/request-contact-email", {
        method: "POST", use: [sensitiveSessionMiddleware],
        body: z.strictObject({ email: contactEmailSchema, password: passwordSchema }),
      }, async (ctx) => {
        const id = ctx.context.session.user.id;
        const { email, password } = ctx.body;
        const found = activeCredentials(eq(user.id, id));
        if (!found?.passwordHash || !await ctx.context.password.verify({ hash: found.passwordHash, password })) throw noSignIn();
        const identifier = emailTokenPurpose + ":" + id;
        const token = await symmetricEncodeJWT({ accountId: id, email, nonce: randomUUID() }, config.secret, emailTokenPurpose, emailTokenSeconds);
        const hash = emailTokenHash(token);
        const now = new Date();
        const eligible = db.transaction((tx) => {
          if (findActivePlatformAccount(tx, id)?.email !== null
            || activeCredentials(eq(user.id, id))?.passwordHash !== found.passwordHash) throw noSignIn();
          if (tx.select({ id: user.id }).from(user).where(eq(user.email, email)).get()) return false;
          tx.delete(verification).where(eq(verification.identifier, identifier)).run();
          tx.insert(verification).values({
            id: randomUUID(), identifier, value: hash, createdAt: now, updatedAt: now,
            expiresAt: new Date(now.getTime() + emailTokenSeconds * 1_000),
          }).run();
          return true;
        }, { behavior: "immediate" });
        if (!eligible) return ctx.json({ status: true as const });
        const url = new URL("/account/sign-in", config.origin);
        url.hash = new URLSearchParams({ verifyEmail: token }).toString();
        try {
          await mail.send({ to: email, subject: "Verify your Folkstead email", text: url.href });
        } catch {
          db.delete(verification).where(and(eq(verification.identifier, identifier), eq(verification.value, hash))).run();
          throw new APIError("SERVICE_UNAVAILABLE", { code: "VERIFICATION_DELIVERY_FAILED", message: "Try sending the verification email again." });
        }
        return ctx.json({ status: true as const });
      }),

      verifyContactEmail: createAuthEndpoint("/verify-contact-email", {
        method: "POST", use: [sensitiveSessionMiddleware], body: z.strictObject({ token: z.string().max(2048) }),
      }, async (ctx) => {
        const id = ctx.context.session.user.id;
        const { token } = ctx.body;
        const proof = emailProofSchema.safeParse(await symmetricDecodeJWT<unknown>(token, config.secret, emailTokenPurpose));
        if (!proof.success || proof.data.accountId !== id) throw emailLinkUnavailable();
        const { email } = proof.data;
        db.transaction((tx) => {
          const now = new Date();
          const used = tx.delete(verification).where(and(
            eq(verification.identifier, emailTokenPurpose + ":" + id), eq(verification.value, emailTokenHash(token)),
            gt(verification.expiresAt, now),
          )).run();
          if (used.changes !== 1 || findActivePlatformAccount(tx, id)?.email !== null) throw emailLinkUnavailable();
          if (tx.select({ id: user.id }).from(user).where(eq(user.email, email)).get()) throw emailConflict();
          tx.update(user).set({ email, emailVerified: true, updatedAt: now }).where(eq(user.id, id)).run();
        }, { behavior: "immediate" });
        return ctx.json({ status: true as const });
      }),
    },
  } satisfies BetterAuthPlugin;
}
