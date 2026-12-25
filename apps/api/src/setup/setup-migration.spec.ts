import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Sqlite from "better-sqlite3";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { expect, it } from "vitest";
import { z } from "zod";
import { memberReminder, membership, user } from "#platform/api/schema";
import { openDatabase } from "../db/database.js";

const schemaOf = (db: Sqlite.Database, type: "trigger") => db.prepare("SELECT name, sql FROM sqlite_schema WHERE type = ? AND sql IS NOT NULL ORDER BY name").all(type);

/** The indexes on the named tables. A table a later migration creates brings its own. */
const indexesOn = (db: Sqlite.Database, tables: readonly unknown[]) => db.prepare("SELECT name, sql, tbl_name FROM sqlite_schema WHERE type = 'index' AND sql IS NOT NULL ORDER BY name").all()
  .filter((index) => tables.includes(z.object({ tbl_name: z.string() }).parse(index).tbl_name));

it("marks existing people as set up and keeps their reminders, while new ones start open", () => {
  const directory = mkdtempSync(join(tmpdir(), "folkstead-setup-upgrade-"));
  const path = join(directory, "legacy.sqlite");
  const migrationsFolder = "apps/api/migrations";
  const journal = z.object({ entries: z.array(z.object({ tag: z.string() })) });
  const { entries } = journal.parse(JSON.parse(readFileSync(join(migrationsFolder, "meta/_journal.json"), "utf8")));
  const upgrade = entries.findIndex(({ tag }) => tag.endsWith("_guided_setup"));
  expect(upgrade).toBeGreaterThan(0);

  try {
    const sqlite = new Sqlite(path);
    const startedAt = Date.now();
    let priorTriggers: unknown[];
    let priorTables: unknown[];
    let priorIndexes: unknown[];
    try {
      sqlite.pragma("foreign_keys = ON");
      sqlite.exec("CREATE TABLE __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)");
      const record = sqlite.prepare("INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)");
      for (const migration of readMigrationFiles({ migrationsFolder }).slice(0, upgrade)) {
        for (const statement of migration.sql) sqlite.exec(statement);
        record.run(migration.hash, migration.folderMillis);
      }
      sqlite.exec(`
        INSERT INTO community (id, slug, name, purpose, guidelines, theme, created_at) VALUES ('garden', 'garden', 'Garden', 'Grow together', 'Be kind', 'grove', 0);
        INSERT INTO user (id, name, email, email_verified, status, created_at, updated_at) VALUES
          ('bea', 'Bea', 'bea@example.test', 1, 'active', 0, 0),
          ('sol', 'Sol', 'sol@example.test', 1, 'suspended', 0, 0),
          ('new', 'New', 'new@example.test', 0, 'staged', 0, 0);
        INSERT INTO membership (id, community_id, account_id, display_name, role, status, created_at) VALUES
          ('garden-bea', 'garden', 'bea', 'Bea', 'admin', 'active', 0),
          ('garden-sol', 'garden', 'sol', 'Sol', 'member', 'suspended', 0),
          ('garden-gone', 'garden', NULL, 'Former member', 'member', 'revoked', 0);
        INSERT INTO member_reminder (community_id, membership_id, id, kind, pending) VALUES
          ('garden', 'garden-bea', 'done', 'usual-times', 0),
          ('garden', 'garden-bea', 'photo', 'profile-photo', 1),
          ('garden', 'garden-bea', 'times', 'usual-times', 1);
      `);
      priorTriggers = schemaOf(sqlite, "trigger");
      priorTables = sqlite.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").pluck().all();
      priorIndexes = indexesOn(sqlite, priorTables);
    } finally {
      sqlite.close();
    }

    const upgraded = openDatabase(path);
    try {
      const { db } = upgraded;
      const accounts = new Map(db.select().from(user).all().map((row) => [row.id, row]));
      const members = new Map(db.select().from(membership).all().map((row) => [row.id, row]));
      for (const completedAt of [accounts.get("bea")?.accountSetupCompletedAt, accounts.get("sol")?.accountSetupCompletedAt,
        members.get("garden-bea")?.setupCompletedAt, members.get("garden-sol")?.setupCompletedAt]) {
        expect(completedAt?.getTime()).toBeGreaterThanOrEqual(startedAt);
        expect(completedAt?.getTime()).toBeLessThanOrEqual(Date.now());
      }
      expect(accounts.get("new")).toMatchObject({ accountSetupCompletedAt: null, accountSetupSkippedSteps: null });
      expect(members.get("garden-gone")).toMatchObject({ setupCompletedAt: null, setupSkippedSteps: null });

      expect(db.$client.prepare("SELECT id, kind, pending FROM member_reminder ORDER BY id").all()).toEqual([
        { id: "done", kind: "usual-times", pending: 0 }, { id: "photo", kind: "profile-photo", pending: 1 }, { id: "times", kind: "usual-times", pending: 1 },
      ]);
      expect(schemaOf(db.$client, "trigger")).toEqual(priorTriggers);
      // Default profile field keys came later, with their own index.
      expect(indexesOn(db.$client, priorTables).filter((index) => !JSON.stringify(index).includes("profile_date_field_default_key"))).toEqual(priorIndexes);
      const row = { communityId: "garden", membershipId: "garden-bea", pending: true } as const;
      db.insert(memberReminder).values({ ...row, id: "setup", kind: "setup" }).run();
      expect(() => db.insert(memberReminder).values({ ...row, id: "again", kind: "setup" }).run()).toThrow(/UNIQUE/);
      expect(() => db.insert(memberReminder).values({ ...row, id: "elsewhere", communityId: "other", kind: "setup" }).run()).toThrow(/FOREIGN KEY/);
      expect(() => db.$client.prepare("INSERT INTO member_reminder VALUES ('garden', 'garden-bea', 'odd', 'anything', 0)").run()).toThrow(/CHECK/);

      const now = new Date();
      db.insert(user).values({ id: "ann", name: "Ann", email: "ann@example.test", createdAt: now, updatedAt: now }).run();
      db.insert(membership).values({ id: "garden-ann", communityId: "garden", accountId: "ann", displayName: "Ann", role: "member", createdAt: now }).run();
      expect(db.select().from(user).all().find(({ id }) => id === "ann")?.accountSetupCompletedAt).toBeNull();
      expect(db.select().from(membership).all().find(({ id }) => id === "garden-ann")?.setupCompletedAt).toBeNull();
      expect(db.$client.pragma("foreign_keys", { simple: true })).toBe(1);
      expect(db.$client.pragma("foreign_key_check")).toEqual([]);
    } finally {
      upgraded.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
