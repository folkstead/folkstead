import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Sqlite from "better-sqlite3";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { expect, it } from "vitest";
import { z } from "zod";
import { membership } from "#platform/api/schema";
import { openDatabase } from "../db/database.js";

const triggers = (db: Sqlite.Database) => db.prepare("SELECT name, sql FROM sqlite_schema WHERE type = 'trigger' AND name <> 'meetup_welcome_blocked_pair' ORDER BY name").all();
const migrationsFolder = "apps/api/migrations";
const journalSchema = z.object({ entries: z.array(z.object({ tag: z.string() })) });

it.each(["community_pages", "member_reminders"])("preserves populated %s databases when adding Last Active", (previous) => {
  const directory = mkdtempSync(join(tmpdir(), "folkstead-last-active-upgrade-"));
  const path = join(directory, "legacy.sqlite");
  const { entries } = journalSchema.parse(JSON.parse(readFileSync(join(migrationsFolder, "meta/_journal.json"), "utf8")));
  const lastApplied = entries.findIndex(({ tag }) => tag.endsWith("_" + previous));
  expect(lastApplied).toBeGreaterThan(0);
  try {
    const sqlite = new Sqlite(path);
    let priorTriggers: unknown[];
    try {
      sqlite.pragma("foreign_keys = ON");
      sqlite.exec("CREATE TABLE __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)");
      const record = sqlite.prepare("INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)");
      for (const migration of readMigrationFiles({ migrationsFolder }).slice(0, lastApplied + 1)) {
        for (const statement of migration.sql) sqlite.exec(statement);
        record.run(migration.hash, migration.folderMillis);
      }
      sqlite.exec(`
        INSERT INTO community (id, slug, name, purpose, guidelines, theme, created_at)
          VALUES ('east', 'east', 'East', 'Grow together', 'Be kind', 'grove', 0),
                 ('west', 'west', 'West', 'Walk together', 'Be kind', 'grove', 0);
        INSERT INTO user (id, name, email, email_verified, created_at, updated_at)
          VALUES ('bea', 'Platform name', 'bea@example.test', 1, 0, 0);
        INSERT INTO membership (id, community_id, account_id, display_name, role, created_at, access_version)
          VALUES ('east-bea', 'east', 'bea', 'East Bea', 'admin', 0, 3),
                 ('west-bea', 'west', 'bea', 'West Bea', 'member', 0, 5);
        INSERT INTO community_pages (community_id, revision, pages) VALUES ('east', 2, '[]');
        INSERT INTO notification_preference (membership_id, detail, muted) VALUES ('west-bea', 'private', 1);
        INSERT INTO community_activity (id, community_id, created_at, kind, actor_id, actor_name, subject_id, subject_name)
          VALUES (1, 'east', 0, 'member-joined', 'east-bea', 'East Bea', 'east-bea', 'East Bea');
      `);
      if (previous === "member_reminders") {
        sqlite.exec("INSERT INTO member_reminder (community_id, membership_id, id, kind, pending) VALUES ('west', 'west-bea', 'reminder', 'usual-times', 1)");
      }
      priorTriggers = triggers(sqlite);
      expect(priorTriggers.length).toBeGreaterThan(0);
    } finally {
      sqlite.close();
    }

    const upgraded = openDatabase(path);
    try {
      const client = upgraded.db.$client;
      expect(client.pragma("foreign_key_check")).toEqual([]);
      expect(client.pragma("integrity_check")).toEqual([{ integrity_check: "ok" }]);
      expect(triggers(client)).toEqual(priorTriggers);
      expect(upgraded.db.select().from(membership).orderBy(membership.id).all().map(
        ({ id, communityId, accountId, role, accessVersion, lastActiveOn }) => ({ id, communityId, accountId, role, accessVersion, lastActiveOn }),
      )).toEqual([
        { id: "east-bea", communityId: "east", accountId: "bea", role: "admin", accessVersion: 3, lastActiveOn: null },
        { id: "west-bea", communityId: "west", accountId: "bea", role: "member", accessVersion: 5, lastActiveOn: null },
      ]);
      expect(client.prepare("SELECT community_id, revision FROM community_pages").all()).toEqual([{ community_id: "east", revision: 2 }]);
      expect(client.prepare("SELECT membership_id, muted FROM notification_preference").all()).toEqual([{ membership_id: "west-bea", muted: 1 }]);
      expect(client.prepare("SELECT community_id, kind, subject_id FROM community_activity").all())
        .toEqual([{ community_id: "east", kind: "member-joined", subject_id: "east-bea" }]);
      expect(client.prepare("SELECT community_id, membership_id, pending FROM member_reminder").all())
        .toEqual(previous === "member_reminders" ? [{ community_id: "west", membership_id: "west-bea", pending: 1 }] : []);
    } finally {
      upgraded.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
