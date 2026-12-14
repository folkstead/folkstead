import { sql } from "drizzle-orm";
import type { Database } from "#platform/api";
import { community, membership, user } from "#platform/api/schema";
import { openDatabase } from "../db/database.js";
import { virtueCrewIdentity } from "../db/schema.js";
import { importIdentities } from "../migration/import-identities.js";
import type { SyntheticCommunity } from "../migration/synthetic-fixtures.js";

type HistoricalMembership = Pick<typeof membership.$inferInsert, "id" | "communityId" | "accountId" | "displayName" | "role" | "status" | "createdAt">;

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
      tx.insert(user).values(staging.db.select().from(user).all()).run();
      for (const row of staging.db.select().from(membership).all()) seedPreActivityMembership(tx, row);
      tx.insert(virtueCrewIdentity).values(staging.db.select().from(virtueCrewIdentity).all()).run();
    });
    return imported.communityId;
  } finally {
    staging.close();
  }
}
