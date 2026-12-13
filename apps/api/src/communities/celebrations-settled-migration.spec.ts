import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Sqlite from "better-sqlite3";
import { asc } from "drizzle-orm";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { expect, it } from "vitest";
import { z } from "zod";
import { chatCelebration, profileDateCelebration } from "../db/schema.js";
import { openDatabase } from "../db/database.js";

const journalSchema = z.object({ entries: z.array(z.object({ tag: z.string() })) });

it("settles every celebration Chat already posted, so none is posted again", () => {
  const directory = mkdtempSync(join(tmpdir(), "folkstead-celebrations-settled-migration-"));
  const path = join(directory, "before-settled.sqlite");
  const communityId = randomUUID();
  const dana = randomUUID();
  const bob = randomUUID();
  const fieldId = randomUUID();
  const celebrations = [
    { memberId: dana, startDate: "2041-02-03", day: "2041-02-10", unit: "week", count: 1 },
    { memberId: dana, startDate: "2041-02-03", day: "2041-03-03", unit: "month", count: 1 },
    { memberId: bob, startDate: "2040-03-10", day: "2041-03-10", unit: "year", count: 1 },
  ] as const;
  try {
    const sqlite = new Sqlite(path);
    try {
      sqlite.pragma("foreign_keys = ON");
      sqlite.exec("CREATE TABLE __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)");
      const record = sqlite.prepare("INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)");
      const { entries } = journalSchema.parse(JSON.parse(readFileSync("apps/api/migrations/meta/_journal.json", "utf8")));
      const settledIndex = entries.findIndex(({ tag }) => tag === "0045_celebrations_settled");
      expect(settledIndex).toBeGreaterThan(0);
      for (const migration of readMigrationFiles({ migrationsFolder: "apps/api/migrations" }).slice(0, settledIndex)) {
        for (const statement of migration.sql) sqlite.exec(statement);
        record.run(migration.hash, migration.folderMillis);
      }
      sqlite.prepare(`INSERT INTO community (id, slug, name, purpose, guidelines, theme, created_at)
        VALUES (?, 'older', 'Older', 'Spend time together', 'Be kind', 'grove', 0)`).run(communityId);
      const account = sqlite.prepare("INSERT INTO user (id, name, email, created_at, updated_at) VALUES (?, ?, ?, 0, 0)");
      const member = sqlite.prepare("INSERT INTO membership (id, community_id, account_id, display_name, role, created_at) VALUES (?, ?, ?, ?, 'member', 0)");
      for (const [id, name] of [[dana, "Dana"], [bob, "Bob"]] as const) {
        const accountId = randomUUID();
        account.run(accountId, name, `${name.toLowerCase()}-${accountId}@example.test`);
        member.run(id, communityId, accountId, name);
      }
      const card = sqlite.prepare(`INSERT INTO chat_message (id, community_id, feed, author_id, create_operation_key, create_fingerprint, sequence, card_kind, created_at, updated_at)
        VALUES (?, ?, 'community', ?, ?, 'card', ?, 'celebration', 0, 0)`);
      const posted = sqlite.prepare(`INSERT INTO chat_celebration (community_id, feed, message_id, member_id, field_id, start_date, day, unit, count)
        VALUES (?, 'community', ?, ?, ?, ?, ?, ?, ?)`);
      for (const [index, { memberId, startDate, day, unit, count }] of celebrations.entries()) {
        const messageId = randomUUID();
        card.run(messageId, communityId, memberId, randomUUID(), index + 1);
        posted.run(communityId, messageId, memberId, fieldId, startDate, day, unit, count);
      }
    } finally {
      sqlite.close();
    }
    const upgraded = openDatabase(path);
    try {
      const settled = upgraded.db.select().from(profileDateCelebration).orderBy(asc(profileDateCelebration.day)).all();
      expect(settled).toEqual(celebrations.map(({ memberId, startDate, day, unit, count }) => ({
        communityId, membershipId: memberId, fieldId, startDate, day, unit, count,
      })));
      // Chat keeps its own record of the cards it posted.
      expect(upgraded.db.select().from(chatCelebration).all()).toHaveLength(celebrations.length);
    } finally {
      upgraded.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
