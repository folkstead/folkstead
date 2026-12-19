import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Sqlite from "better-sqlite3";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { expect, it } from "vitest";
import { z } from "zod";
import { MembershipGuard } from "#platform/api";
import { memberReminder } from "#platform/api/schema";
import { openDatabase } from "../db/database.js";

const triggers = (db: Sqlite.Database) => db.prepare("SELECT name, sql FROM sqlite_schema WHERE type = 'trigger' AND name <> 'meetup_welcome_blocked_pair' ORDER BY name").all();

it("adds reminders to an existing database and preserves saved admin permissions", () => {
  const directory = mkdtempSync(join(tmpdir(), "folkstead-reminders-upgrade-"));
  const path = join(directory, "legacy.sqlite");
  const migrationsFolder = "apps/api/migrations";
  const journal = z.object({ entries: z.array(z.object({ tag: z.string() })) });
  const { entries } = journal.parse(JSON.parse(readFileSync(join(migrationsFolder, "meta/_journal.json"), "utf8")));
  const upgrade = entries.findIndex(({ tag }) => tag.endsWith("_member_reminders"));
  expect(upgrade).toBeGreaterThan(0);

  try {
    const sqlite = new Sqlite(path);
    let priorTriggers: unknown[];
    try {
      sqlite.pragma("foreign_keys = ON");
      sqlite.exec("CREATE TABLE __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)");
      const record = sqlite.prepare("INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)");
      for (const migration of readMigrationFiles({ migrationsFolder }).slice(0, upgrade)) {
        for (const statement of migration.sql) sqlite.exec(statement);
        record.run(migration.hash, migration.folderMillis);
      }
      sqlite.exec(`
        INSERT INTO community (id, slug, name, purpose, guidelines, theme, created_at, admin_permissions)
          VALUES ('garden', 'garden', 'Garden', 'Grow together', 'Be kind', 'grove', 0, '{"settings":false,"removeMembers":false}');
        INSERT INTO user (id, name, email, email_verified, created_at, updated_at)
          VALUES ('bea', 'Platform name', 'bea@example.test', 1, 0, 0);
        INSERT INTO membership (id, community_id, account_id, display_name, role, created_at)
          VALUES ('garden-bea', 'garden', 'bea', 'Bea', 'admin', 0);
        INSERT INTO notification_preference (membership_id, detail, muted) VALUES ('garden-bea', 'private', 1);
        INSERT INTO community_pages (community_id, revision, pages) VALUES ('garden', 2, '[]');
      `);
      priorTriggers = triggers(sqlite);
      expect(priorTriggers.length).toBeGreaterThan(0);
    } finally {
      sqlite.close();
    }

    const upgraded = openDatabase(path);
    const fresh = openDatabase(":memory:");
    try {
      const guard = new MembershipGuard(upgraded.db);
      expect(guard.require("bea", "garden", "memberReminders").membership.displayName).toBe("Bea");
      expect(() => guard.require("bea", "garden", "settings")).toThrow();
      expect(() => guard.require("bea", "garden", "removeMembers")).toThrow();
      const client = upgraded.db.$client;
      expect(triggers(client)).toEqual(priorTriggers);
      expect(triggers(fresh.db.$client)).toEqual(priorTriggers);
      expect(client.prepare("SELECT membership_id, detail, muted FROM notification_preference").all())
        .toEqual([{ membership_id: "garden-bea", detail: "private", muted: 1 }]);
      expect(client.prepare("SELECT community_id, revision, pages FROM community_pages").all())
        .toEqual([{ community_id: "garden", revision: 2, pages: "[]" }]);
      const row = { communityId: "garden", membershipId: "garden-bea", kind: "usual-times", pending: true } as const;
      upgraded.db.insert(memberReminder).values({ ...row, id: "first" }).run();
      expect(() => upgraded.db.insert(memberReminder).values({ ...row, id: "duplicate" }).run()).toThrow();
      expect(() => upgraded.db.insert(memberReminder).values({ ...row, id: "wrong-community", communityId: "other" }).run()).toThrow();
      expect(upgraded.db.$client.pragma("foreign_key_check")).toEqual([]);
    } finally {
      fresh.close();
      upgraded.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
