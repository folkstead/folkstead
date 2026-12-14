import { eq } from "drizzle-orm";
import { findActivePlatformAccount } from "#platform/api";
import type { Database } from "#platform/api";
import { community } from "#platform/api/schema";

/** Admission uses current policy. Existing memberships use their own status. */
export function accountEligibleToJoin(db: Pick<Database, "select">, communityId: string, accountId: string) {
  const account = findActivePlatformAccount(db, accountId);
  if (!account) return;
  const settings = db.select({ emailPolicy: community.emailPolicy }).from(community).where(eq(community.id, communityId)).get();
  if (settings?.emailPolicy === "no-email-required" || (settings?.emailPolicy === "verified-email-required" && account.email !== null)) {
    return account;
  }
}
