import { and, eq, or, sql } from "drizzle-orm";
import type { AnySQLiteColumn } from "drizzle-orm/sqlite-core";
import type { Database } from "./database.js";
import { passkey, user } from "./schema.js";
import { reservedEmailDomain as placeholderDomain } from "#contracts/account";

export function placeholderEmail(accountId: string) {
  return accountId + placeholderDomain;
}

export function isPlaceholderEmail(email: string) {
  return email.trim().toLowerCase().endsWith(placeholderDomain);
}

type AccountColumns = {
  [Key in "id" | "status" | "email" | "emailVerified" | "emailFree"]: AnySQLiteColumn<{ data: (typeof user.$inferSelect)[Key] }>;
};

export function activePlatformAccount(account: AccountColumns = user) {
  return and(eq(account.status, "active"), or(
    and(eq(account.emailVerified, true), sql`substr(lower(trim(${account.email})), ${-placeholderDomain.length}) <> ${placeholderDomain}`),
    // The admission marker distinguishes an email-free account from an unverified email signup.
    and(eq(account.emailFree, true), eq(account.emailVerified, false), sql`${account.email} = ${account.id} || ${placeholderDomain}`),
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

export function hasPasskey(db: Pick<Database, "select">, accountId: string) {
  return db.select({ id: passkey.id }).from(passkey).where(eq(passkey.userId, accountId)).get() !== undefined;
}
