import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { eq } from "drizzle-orm";
import type { AppConfig } from "../config.js";
import type { AppDatabase } from "../db/database.js";
import { user } from "#platform/api/schema";
import { findActivePlatformAccount, isPlaceholderEmail } from "#platform/api";
import type { MailService } from "#platform/api";

export function createAuth(
  config: AppConfig,
  db: AppDatabase,
  mail: MailService,
  runInBackground: (task: Promise<unknown>) => void,
) {
  const accountStatus = (id: string) => db.select({ status: user.status }).from(user).where(eq(user.id, id)).get()?.status;

  return betterAuth({
    appName: "Folkstead",
    baseURL: config.origin,
    secret: config.secret,
    database: drizzleAdapter(db, { provider: "sqlite" }),
    trustedOrigins: [config.origin, ...config.nativeOrigins],
    logger: { disabled: true },
    advanced: { ...(config.demo ? { cookiePrefix: config.demo.cookiePrefix } : {}), useSecureCookies: !config.local, backgroundTasks: { handler: runInBackground } },
    rateLimit: { enabled: !config.local },
    session: { cookieCache: { enabled: false } },
    user: { additionalFields: { status: { type: ["active", "suspended", "staged"], input: false, defaultValue: "active" } } },
    hooks: {
      after: createAuthMiddleware((ctx): Promise<void | { user: { email: null } }> => {
        const data: unknown = ctx.context.returned;
        if (typeof data !== "object" || data === null || !("user" in data)) return Promise.resolve();
        const account = data.user;
        if (typeof account === "object" && account !== null && "email" in account
          && typeof account.email === "string" && isPlaceholderEmail(account.email)) {
          return Promise.resolve(ctx.json({ ...data, user: { ...account, email: null } }));
        }
        return Promise.resolve();
      }),
      before: createAuthMiddleware((ctx): Promise<void | { status: boolean; message?: string }> => {
        const body: unknown = ctx.body;
        const email = typeof body === "object" && body !== null && "email" in body ? body.email : undefined;
        if (typeof email === "string" && isPlaceholderEmail(email)) {
          if (ctx.path === "/sign-up/email") {
            throw new APIError("BAD_REQUEST", { code: "INVALID_EMAIL", message: "Invalid email" });
          }
          if (ctx.path === "/sign-in/email") {
            throw new APIError("UNAUTHORIZED", { code: "INVALID_EMAIL_OR_PASSWORD", message: "Invalid email or password" });
          }
          if (ctx.path === "/send-verification-email") return Promise.resolve(ctx.json({ status: true }));
          if (ctx.path === "/request-password-reset") {
            return Promise.resolve(ctx.json({ status: true, message: "If this email exists in our system, check your email for the reset link" }));
          }
        }
        return Promise.resolve();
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
