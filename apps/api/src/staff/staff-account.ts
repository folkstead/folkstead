import { NotFoundException } from "@nestjs/common";
import type { AppConfig } from "../config.js";
import { findActivePlatformAccount } from "#platform/api";
import type { Database } from "#platform/api";

// Staff are listed by email in the configuration and must have a verified, active platform account.
export function isStaff(db: Pick<Database, "select">, config: Pick<AppConfig, "staffEmails">, accountId: string) {
  const email = findActivePlatformAccount(db, accountId)?.email;
  return email != null && config.staffEmails.includes(email.toLowerCase());
}

/** Anyone else gets the same answer as for a page that does not exist. */
export function requireStaff(db: Pick<Database, "select">, config: Pick<AppConfig, "staffEmails">, accountId: string) {
  if (!isStaff(db, config, accountId)) throw new NotFoundException({ code: "NOT_FOUND" });
}
