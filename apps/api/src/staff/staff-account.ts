import { NotFoundException } from "@nestjs/common";
import { eq } from "drizzle-orm";
import type { AppConfig } from "../config.js";
import type { Database } from "#platform/api";
import { user } from "#platform/api/schema";

// Staff are listed by email in the configuration and must have a verified, active platform account.
export function isStaff(db: Pick<Database, "select">, config: Pick<AppConfig, "staffEmails">, accountId: string) {
  const account = db.select().from(user).where(eq(user.id, accountId)).get();
  return account !== undefined && account.emailVerified && account.status === "active" && config.staffEmails.includes(account.email.toLowerCase());
}

/** Anyone else gets the same answer as for a page that does not exist. */
export function requireStaff(db: Pick<Database, "select">, config: Pick<AppConfig, "staffEmails">, accountId: string) {
  if (!isStaff(db, config, accountId)) throw new NotFoundException({ code: "NOT_FOUND" });
}
