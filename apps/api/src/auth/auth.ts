import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { eq } from "drizzle-orm";
import type { AppConfig } from "../config.js";
import type { AppDatabase } from "../db/database.js";
import { user } from "../db/schema.js";
import type { MailService } from "../mail/mail.service.js";

export { AUTH } from "#platform/api";

export function createAuth(
  config: AppConfig,
  db: AppDatabase,
  mail: MailService,
  runInBackground: (task: Promise<unknown>) => void,
) {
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
    user: { additionalFields: { status: { type: ["active", "suspended"], input: false, defaultValue: "active" } } },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      minPasswordLength: 8,
      revokeSessionsOnPasswordReset: true,
      async sendResetPassword({ user: account, url }) {
        if (db.select({ status: user.status }).from(user).where(eq(user.id, account.id)).get()?.status !== "active") return;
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
      session: {
        create: {
          before(session) {
            const account = db.select({ status: user.status }).from(user).where(eq(user.id, session.userId)).get();
            if (account?.status !== "active") {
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
