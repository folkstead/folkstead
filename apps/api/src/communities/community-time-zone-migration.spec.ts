import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Sqlite from "better-sqlite3";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { expect, it } from "vitest";
import { z } from "zod";
import { openDatabase } from "../db/database.js";
import { communityFeatures } from "#platform/api";
import { community } from "#platform/api/schema";

const journalSchema = z.object({ entries: z.array(z.object({ tag: z.string() })) });

it("backfills each community's zone from its most recent Meetup, and UTC when it has none", () => {
  const directory = mkdtempSync(join(tmpdir(), "folkstead-zone-migration-"));
  const path = join(directory, "before-zones.sqlite");
  const ids = {
    account: randomUUID(), withMeetups: randomUUID(), withoutMeetups: randomUUID(), organizer: randomUUID(), other: randomUUID(), otherOrganizer: randomUUID(),
  };
  try {
    const sqlite = new Sqlite(path);
    try {
      sqlite.pragma("foreign_keys = ON");
      sqlite.exec("CREATE TABLE __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)");
      const record = sqlite.prepare("INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)");
      const migrations = readMigrationFiles({ migrationsFolder: "apps/api/migrations" });
      // Everything before the backfill, which runs with any later migrations when the database is opened below.
      const { entries } = journalSchema.parse(JSON.parse(readFileSync("apps/api/migrations/meta/_journal.json", "utf8")));
      const backfill = entries.findIndex(({ tag }) => tag === "0028_community_time_zone_backfill");
      expect(backfill).toBeGreaterThan(0);
      for (const migration of migrations.slice(0, backfill)) {
        for (const statement of migration.sql) sqlite.exec(statement);
        record.run(migration.hash, migration.folderMillis);
      }
      sqlite.prepare("INSERT INTO user (id, name, email, created_at, updated_at) VALUES (?, 'Member', 'zone@example.test', 0, 0)").run(ids.account);
      for (const [id, slug] of [[ids.withMeetups, "with"], [ids.withoutMeetups, "without"], [ids.other, "other"]] as const) {
        sqlite.prepare(`INSERT INTO community (id, slug, name, purpose, guidelines, theme, created_at)
          VALUES (?, ?, ?, 'Spend time together', 'Be kind', 'grove', 0)`).run(id, slug, slug);
      }
      for (const [id, communityId] of [[ids.organizer, ids.withMeetups], [ids.otherOrganizer, ids.other]] as const) {
        sqlite.prepare(`INSERT INTO membership (id, community_id, account_id, display_name, role, created_at)
          VALUES (?, ?, ?, 'Member', 'owner', 0)`).run(id, communityId, ids.account);
      }
      const insertMeetup = sqlite.prepare(`INSERT INTO meetup (id, community_id, organizer_id, create_operation_key, create_fingerprint, title,
        description, start_at, planning_zone, duration_minutes, mode, location, meeting_url, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'f', 'Walk', '', 0, ?, 60, 'in-person', '', '', ?, 0)`);
      insertMeetup.run(randomUUID(), ids.withMeetups, ids.organizer, "a", "America/Chicago", 100);
      insertMeetup.run(randomUUID(), ids.withMeetups, ids.organizer, "b", "Europe/Paris", 300);
      insertMeetup.run(randomUUID(), ids.withMeetups, ids.organizer, "c", "Asia/Tokyo", 200);
      insertMeetup.run(randomUUID(), ids.other, ids.otherOrganizer, "d", "Australia/Perth", 50);
    } finally {
      sqlite.close();
    }
    const upgraded = openDatabase(path);
    try {
      const zones = Object.fromEntries(upgraded.db.select({ slug: community.slug, zone: community.timeZone }).from(community).all().map(({ slug, zone }) => [slug, zone]));
      expect(zones).toEqual({ with: "Europe/Paris", without: "UTC", other: "Australia/Perth" });
      // Both notices are on, now as the default of their switches.
      for (const row of upgraded.db.select().from(community).all()) expect(communityFeatures(row)).toEqual(expect.arrayContaining(["join-notices", "attendance-notices"]));
    } finally {
      upgraded.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
