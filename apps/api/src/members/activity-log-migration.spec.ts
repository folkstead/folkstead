import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Sqlite from "better-sqlite3";
import { eq } from "drizzle-orm";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { expect, it } from "vitest";
import { z } from "zod";
import { searchCommunityActivity } from "#platform/api";
import { communityActivity, membership } from "#platform/api/schema";
import { openDatabase } from "../db/database.js";

it("upgrades existing Chat moderation history within the retention period", () => {
  const directory = mkdtempSync(join(tmpdir(), "folkstead-activity-upgrade-"));
  const path = join(directory, "legacy.sqlite");
  const migrationsFolder = "apps/api/migrations";
  const journal = z.object({ entries: z.array(z.object({ tag: z.string() })) });
  const { entries } = journal.parse(JSON.parse(readFileSync(join(migrationsFolder, "meta/_journal.json"), "utf8")));
  const upgrade = entries.findIndex(({ tag }) => tag.endsWith("_community_activity"));
  expect(upgrade).toBeGreaterThan(0);

  try {
    const sqlite = new Sqlite(path);
    try {
      sqlite.pragma("foreign_keys = ON");
      sqlite.exec("CREATE TABLE __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)");
      const record = sqlite.prepare("INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)");
      for (const migration of readMigrationFiles({ migrationsFolder }).slice(0, upgrade)) {
        for (const statement of migration.sql) sqlite.exec(statement);
        record.run(migration.hash, migration.folderMillis);
      }
      sqlite.exec(`
        INSERT INTO community (id, slug, name, purpose, guidelines, theme, created_at)
          VALUES ('garden', 'garden', 'Garden', 'Grow together', 'Be kind', 'grove', 0);
        INSERT INTO user (id, name, email, created_at, updated_at)
          VALUES ('al', 'Platform name', 'al@example.test', 0, 0), ('bea', 'Platform name', 'bea@example.test', 0, 0);
        INSERT INTO membership (id, community_id, account_id, display_name, role, created_at)
          VALUES ('garden-al', 'garden', 'al', 'Al', 'owner', 0), ('garden-bea', 'garden', 'bea', 'Bea', 'member', 0);
        INSERT INTO chat_message (id, community_id, feed, author_id, create_operation_key, create_fingerprint, sequence, created_at, updated_at)
          VALUES ('old-message', 'garden', 'community', 'garden-bea', 'once', 'old', 1, 0, 0),
                 ('recent-announcement', 'garden', 'announcements', 'garden-al', 'once', 'recent', 1, 0, 0);
      `);
      const add = sqlite.prepare(`INSERT INTO chat_moderation_action (id, community_id, feed, message_id, actor_id, target_id, reason, created_at)
        VALUES (?, 'garden', ?, ?, ?, ?, ?, ?)`);
      add.run("old", "community", "old-message", "garden-al", "garden-bea", "Expired reason", 0);
      add.run("recent", "announcements", "recent-announcement", "garden-bea", "garden-al", "Current reason", Date.now() - 1_000);
    } finally {
      sqlite.close();
    }

    const upgraded = openDatabase(path);
    try {
      expect(upgraded.db.select().from(communityActivity).all()).toMatchObject([{
        communityId: "garden", kind: "announcement-removed", actorId: "garden-bea", actorName: "Bea",
        subjectId: "garden-al", subjectName: "Al", previousName: null, reason: "Current reason",
      }]);
      expect(upgraded.db.$client.prepare("SELECT name FROM sqlite_master WHERE name = 'chat_moderation_action'").get()).toBeUndefined();
      upgraded.db.update(membership).set({ displayName: "Bea Reyes" }).where(eq(membership.id, "garden-bea")).run();
      const history = [
        { kind: "name-changed", actorName: "Bea Reyes", subjectName: "Bea Reyes", previousName: "Bea" },
        { kind: "announcement-removed", actorName: "Bea", subjectName: "Al", reason: "Current reason" },
      ];
      for (const name of ["Bea", "Bea Reyes"]) {
        expect(searchCommunityActivity(upgraded.db, "garden", { name }).items).toMatchObject(history);
      }
      expect(upgraded.db.$client.pragma("foreign_key_check")).toEqual([]);
    } finally {
      upgraded.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
