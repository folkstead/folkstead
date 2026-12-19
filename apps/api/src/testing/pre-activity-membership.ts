import { sql } from "drizzle-orm";
import type { Database } from "#platform/api";
import { community, membership, user } from "#platform/api/schema";
import { openDatabase } from "../db/database.js";
import { virtueCrewIdentity } from "../db/schema.js";
import { importIdentities } from "../migration/import-identities.js";
import type { SyntheticCommunity } from "../migration/synthetic-fixtures.js";

type HistoricalMembership = Pick<typeof membership.$inferInsert, "id" | "communityId" | "accountId" | "displayName" | "role" | "status" | "createdAt">;

type HistoricalUser = Omit<typeof user.$inferInsert, "accountSetupCompletedAt" | "accountSetupSkippedSteps">;

/** The user columns that existed before guided setup. */
export const preSetupUserColumns = {
  id: user.id, name: user.name, email: user.email, emailVerified: user.emailVerified, emailFree: user.emailFree, username: user.username,
  passwordResetNotice: user.passwordResetNotice, image: user.image, createdAt: user.createdAt, updatedAt: user.updatedAt, status: user.status,
};

/** Insert only columns that existed before guided setup. */
export function seedPreSetupUser(db: Pick<Database, "run">, row: HistoricalUser) {
  db.run(sql`INSERT INTO user (id, name, email, email_verified, email_free, username, password_reset_notice, image, created_at, updated_at, status)
    VALUES (${row.id}, ${row.name}, ${row.email}, ${row.emailVerified ? 1 : 0}, ${row.emailFree ? 1 : 0}, ${row.username ?? null},
      ${row.passwordResetNotice ?? null}, ${row.image ?? null}, ${row.createdAt.getTime()}, ${row.updatedAt.getTime()}, ${row.status ?? "active"})`);
}

/** Insert only columns that existed before the activity migration. */
export function seedPreActivityMembership(db: Pick<Database, "run">, row: HistoricalMembership) {
  db.run(sql`INSERT INTO membership (id, community_id, account_id, display_name, role, status, created_at)
    VALUES (${row.id}, ${row.communityId}, ${row.accountId ?? null}, ${row.displayName}, ${row.role},
      ${row.status ?? "active"}, ${row.createdAt.getTime()})`);
}

/** Stage the canonical synthetic identities, then copy their records into the historical fixture. */
export function seedPreActivityIdentities(db: Pick<Database, "transaction">,
  { slug, name, members, references }: SyntheticCommunity) {
  const staging = openDatabase(":memory:");
  try {
    const imported = importIdentities(staging.db, { slug, name, members, references }, "commit");
    if (!imported.communityId) throw new Error("Expected staged synthetic identities");
    db.transaction((tx) => {
      tx.insert(community).values(staging.db.select().from(community).all()).run();
      for (const row of staging.db.select().from(user).all()) seedPreSetupUser(tx, row);
      for (const row of staging.db.select().from(membership).all()) seedPreActivityMembership(tx, row);
      tx.insert(virtueCrewIdentity).values(staging.db.select().from(virtueCrewIdentity).all()).run();
    });
    return imported.communityId;
  } finally {
    staging.close();
  }
}
