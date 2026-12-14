import { and, eq, or, sql } from "drizzle-orm";
import type { Database } from "./database.js";
import { user } from "./schema.js";

const placeholderDomain = "@folkstead.placeholder.invalid";

export function placeholderEmail(accountId: string) {
  return accountId + placeholderDomain;
}

export function isPlaceholderEmail(email: string) {
  return email.trim().toLowerCase().endsWith(placeholderDomain);
}

export function activePlatformAccount() {
  return and(eq(user.status, "active"), or(
    and(eq(user.emailVerified, true), sql`substr(lower(trim(${user.email})), ${-placeholderDomain.length}) <> ${placeholderDomain}`),
    // The admission marker distinguishes an email-free account from an unverified email signup.
    and(eq(user.emailFree, true), eq(user.emailVerified, false), sql`${user.email} = ${user.id} || ${placeholderDomain}`),
  ));
}

export interface PlatformAccount {
  id: string;
  email: string | null;
}

export function findActivePlatformAccount(db: Pick<Database, "select">, id: string): PlatformAccount | undefined {
  const account = db.select({ id: user.id, email: user.email, emailVerified: user.emailVerified })
    .from(user).where(and(eq(user.id, id), activePlatformAccount())).get();
  if (account) return { id: account.id, email: account.emailVerified ? account.email : null };
}
