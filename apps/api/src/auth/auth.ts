import { betterAuth } from "better-auth";
import { passkey } from "@better-auth/passkey";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware, getAuthoritativeSessionFromCtx } from "better-auth/api";
import { deleteSessionCookie } from "better-auth/cookies";
import { verifyJWT } from "better-auth/crypto";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { AppConfig } from "../config.js";
import { demoPasskeyOrigin } from "../config.js";
import type { AppDatabase } from "../db/database.js";
import { session } from "../db/schema/auth.js";
import { passkey as passkeyRecord, user } from "#platform/api/schema";
import { deleteAccountPasskeyHeader } from "#contracts/account";
import { findActivePlatformAccount, isPlaceholderEmail } from "#platform/api";
import type { MailService } from "#platform/api";
import { signInMethods } from "./sign-in-methods.js";
import { communityPasswordRecovery } from "./community-password-reset.js";
import { ageConfirmationError } from "../../../../libs/contracts/src/legal.js";
import { invalidDeletionProof } from "./account-deletion.js";
import type { AccountDeletion } from "./account-deletion.js";

export const cloudflareClientAddressHeader = "cf-connecting-ip";

const verificationClaims = z.object({ email: z.string(), updateTo: z.string().optional() });
const passkeyOptionsUser = z.object({ name: z.string(), displayName: z.string() }).passthrough();
const passkeyAssertion = z.object({ response: z.object({ id: z.string() }) });
const passkeySignIn = z.object({ session: z.object({ id: z.string(), userId: z.string() }), user: z.object({ id: z.string() }) });

export function createAuth(
  config: AppConfig,
  db: AppDatabase,
  mail: MailService,
  runInBackground: (task: Promise<unknown>) => void,
  deletion: AccountDeletion,
  sweepDeletedPhotos: () => Promise<unknown>,
) {
  const accountStatus = (id: string) => db.select({ status: user.status }).from(user).where(eq(user.id, id)).get()?.status;
  const localPasskeyOrigin = demoPasskeyOrigin(config);

  return betterAuth({
    appName: "Folkstead",
    baseURL: config.origin,
    secret: config.secret,
    database: drizzleAdapter(db, { provider: "sqlite" }),
    trustedOrigins: [config.origin, ...config.nativeOrigins, ...(localPasskeyOrigin ? [localPasskeyOrigin] : [])],
    logger: { disabled: true },
    advanced: {
      ...(config.demo ? { cookiePrefix: config.demo.cookiePrefix } : {}),
      ...(config.clientAddress === "cloudflare-tunnel" ? { ipAddress: { ipAddressHeaders: [cloudflareClientAddressHeader] } } : {}),
      useSecureCookies: !config.local,
      backgroundTasks: { handler: runInBackground },
    },
    rateLimit: { enabled: !config.local },
    plugins: [
      signInMethods(db, config, mail, deletion, sweepDeletedPhotos),
      communityPasswordRecovery(db),
      passkey({
        rpID: new URL(localPasskeyOrigin ?? config.origin).hostname,
        authenticatorSelection: { residentKey: "required", userVerification: "required" },
        advanced: { webAuthnChallengeCookie: (config.demo?.cookiePrefix ?? "better-auth") + ".passkey_challenge" },
      }),
    ],
    session: { cookieCache: { enabled: false } },
    user: { additionalFields: { status: { type: ["active", "suspended", "staged"], input: false, defaultValue: "active" } } },
    hooks: {
      after: createAuthMiddleware(async (ctx) => {
        if (ctx.path === "/passkey/verify-authentication"
          && (ctx.headers?.get(deleteAccountPasskeyHeader) ?? ctx.request?.headers.get(deleteAccountPasskeyHeader)) === "true") {
          // Preserve the endpoint's errors. A session in its result means Better Auth accepted the assertion.
          const signIn = passkeySignIn.safeParse(ctx.context.returned);
          if (!signIn.success) return;
          try {
            const original = await getAuthoritativeSessionFromCtx(ctx);
            const assertion = passkeyAssertion.safeParse(ctx.body);
            if (!original || original.user.id !== signIn.data.user.id || original.user.id !== signIn.data.session.userId
              || !assertion.success) throw invalidDeletionProof();
            deletion.delete(original.user.id, original.session.id, { credentialId: assertion.data.response.id });
          } catch (error) {
            // Keep the original browser session if deletion fails after Better Auth verified the passkey.
            ctx.context.responseHeaders?.delete("set-cookie");
            db.delete(session).where(and(
              eq(session.id, signIn.data.session.id), eq(session.userId, signIn.data.session.userId),
            )).run();
            throw error;
          }
          ctx.context.responseHeaders?.delete("set-cookie");
          deleteSessionCookie(ctx);
          await sweepDeletedPhotos();
          return ctx.json({ status: true });
        }
        const data: unknown = ctx.context.returned;
        if (typeof data !== "object" || data === null || !("user" in data)) return;
        if (ctx.path === "/passkey/generate-register-options") {
          const parsed = passkeyOptionsUser.safeParse(data.user);
          if (parsed.success) {
            const { name, displayName } = parsed.data;
            if (isPlaceholderEmail(name) || isPlaceholderEmail(displayName)) {
              return ctx.json({ ...data, user: {
                ...parsed.data,
                name: isPlaceholderEmail(name) ? "Folkstead account" : name,
                displayName: isPlaceholderEmail(displayName) ? "Folkstead account" : displayName,
              } });
            }
          }
        }
        const account = data.user;
        if (typeof account === "object" && account !== null && "email" in account
          && typeof account.email === "string" && isPlaceholderEmail(account.email)) {
          return ctx.json({ ...data, user: { ...account, email: null } });
        }
      }),
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path === "/passkey/verify-authentication"
          && (ctx.headers?.get(deleteAccountPasskeyHeader) ?? ctx.request?.headers.get(deleteAccountPasskeyHeader)) === "true") {
          const original = await getAuthoritativeSessionFromCtx(ctx);
          const assertion = passkeyAssertion.safeParse(ctx.body);
          const key = assertion.success ? db.select({ userId: passkeyRecord.userId }).from(passkeyRecord)
            .where(eq(passkeyRecord.credentialID, assertion.data.response.id)).get() : undefined;
          if (!original || key?.userId !== original.user.id) throw invalidDeletionProof();
          deletion.requireNoSoleOwnership(original.user.id);
        }
        if (ctx.path === "/verify-email" && typeof ctx.query?.token === "string") {
          const payload = verificationClaims.safeParse(await verifyJWT<unknown>(ctx.query.token, config.secret));
          if (payload.success && (isPlaceholderEmail(payload.data.email)
            || (payload.data.updateTo !== undefined && isPlaceholderEmail(payload.data.updateTo)))) {
            throw new APIError("BAD_REQUEST", { code: "INVALID_TOKEN", message: "Invalid token" });
          }
        }
        const body: unknown = ctx.body;
        if (ctx.path === "/sign-up/email" && !z.object({ ageConfirmed: z.literal(true) }).safeParse(body).success) {
          throw new APIError("BAD_REQUEST", { code: "AGE_CONFIRMATION_REQUIRED", message: ageConfirmationError });
        }
        const email = typeof body === "object" && body !== null && "email" in body ? body.email : undefined;
        if (typeof email === "string" && isPlaceholderEmail(email)) {
          if (ctx.path === "/sign-up/email") {
            throw new APIError("BAD_REQUEST", { code: "INVALID_EMAIL", message: "Invalid email" });
          }
          if (ctx.path === "/sign-in/email") {
            throw new APIError("UNAUTHORIZED", { code: "INVALID_EMAIL_OR_PASSWORD", message: "Invalid email or password" });
          }
          if (ctx.path === "/send-verification-email") return ctx.json({ status: true });
          if (ctx.path === "/request-password-reset") {
            return ctx.json({ status: true, message: "If this email exists in our system, check your email for the reset link" });
          }
        }
      }),
    },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      minPasswordLength: 8,
      revokeSessionsOnPasswordReset: true,
      async sendResetPassword({ user: account, url }) {
        if (isPlaceholderEmail(account.email) || accountStatus(account.id) !== "active") return;
        try {
          await mail.send({ to: account.email, subject: "Reset your Folkstead password", text: url });
        } catch {
          // A transport failure must preserve the same public recovery response.
          console.error("Folkstead password recovery mail could not be delivered.");
        }
      },
    },
    emailVerification: {
      sendOnSignUp: false,
      async sendVerificationEmail({ user: account, url }) {
        if (isPlaceholderEmail(account.email) || accountStatus(account.id) === "staged") return;
        try {
          await mail.send({ to: account.email, subject: "Verify your Folkstead email", text: url });
        } catch {
          throw new APIError("SERVICE_UNAVAILABLE", {
            code: "VERIFICATION_DELIVERY_FAILED",
            message: "Verification mail could not be delivered",
          });
        }
      },
    },
    databaseHooks: {
      verification: {
        create: {
          before(verification) {
            if (verification.identifier.startsWith("reset-password:")) {
              const account = db.select({ status: user.status, email: user.email }).from(user).where(eq(user.id, verification.value)).get();
              if (account && (account.status === "staged" || isPlaceholderEmail(account.email))) return Promise.resolve(false);
            }
            return Promise.resolve();
          },
        },
      },
      session: {
        create: {
          before(session) {
            if (!findActivePlatformAccount(db, session.userId)) {
              throw new APIError("UNAUTHORIZED", { code: "INVALID_EMAIL_OR_PASSWORD", message: "Invalid email or password" });
            }
            return Promise.resolve();
          },
        },
      },
    },
  });
}

export type PlatformAuth = ReturnType<typeof createAuth>;
