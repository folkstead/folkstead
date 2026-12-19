import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Sqlite from "better-sqlite3";
import { eq } from "drizzle-orm";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { expect, it } from "vitest";
import { z } from "zod";
import { comparableDisplayName } from "#platform/api";
import { communityActivity, membership } from "#platform/api/schema";
import {
  chatDailyRoundupSettings, chatMessage, chatMessageReport, meetup, meetupPhoto, meetupPhotoReport,
  meetupSeries, pushJob, quickInvitePushEvent, staffAccessLog,
} from "../db/schema.js";
import { openDatabase } from "../db/database.js";

function catalog(sqlite: Sqlite.Database) {
  return sqlite.prepare("SELECT type, name, tbl_name, sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' AND name <> '__drizzle_migrations' ORDER BY type, name").all();
}

function triggers(sqlite: Sqlite.Database) {
  return sqlite.prepare("SELECT name, sql FROM sqlite_schema WHERE type = 'trigger' AND name <> 'meetup_welcome_blocked_pair' ORDER BY name").all();
}

it("adds the same protected photo schema to fresh and populated databases while preserving prior triggers and reports", () => {
  const directory = mkdtempSync(join(tmpdir(), "folkstead-meetup-photo-upgrade-"));
  const path = join(directory, "legacy.sqlite");
  const migrationsFolder = "apps/api/migrations";
  const { entries } = z.object({ entries: z.array(z.object({ tag: z.string() })) })
    .parse(JSON.parse(readFileSync(join(migrationsFolder, "meta/_journal.json"), "utf8")));
  const upgrade = entries.findIndex(({ tag }) => tag.endsWith("_shared_meetup_photos"));
  expect(upgrade).toBeGreaterThan(0);
  try {
    const sqlite = new Sqlite(path);
    let priorTriggers: unknown[];
    try {
      sqlite.pragma("foreign_keys = ON");
      sqlite.function("activity_name", { deterministic: true }, (name: unknown) => typeof name === "string" ? comparableDisplayName(name) : null);
      sqlite.exec("CREATE TABLE __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)");
      const record = sqlite.prepare("INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)");
      sqlite.transaction(() => {
        for (const migration of readMigrationFiles({ migrationsFolder }).slice(0, upgrade)) {
          for (const statement of migration.sql) sqlite.exec(statement);
          record.run(migration.hash, migration.folderMillis);
        }
      })();
      sqlite.exec(`
        INSERT INTO community (id, slug, name, purpose, guidelines, theme, created_at)
          VALUES ('garden', 'garden', 'Garden', 'Grow together', 'Be kind', 'grove', 0),
                 ('other', 'other', 'Other', 'Talk together', 'Be kind', 'grove', 0);
        INSERT INTO user (id, name, email, created_at, updated_at)
          VALUES ('al', 'Al', 'al@example.test', 0, 0), ('bea', 'Bea', 'bea@example.test', 0, 0), ('staff', 'Staff', 'staff@example.test', 0, 0);
        INSERT INTO membership (id, community_id, account_id, display_name, role, created_at)
          VALUES ('garden-al', 'garden', 'al', 'Al', 'owner', 0), ('garden-bea', 'garden', 'bea', 'Bea', 'member', 0);
        INSERT INTO meetup (id, community_id, organizer_id, create_operation_key, create_fingerprint, title, description, start_at,
          planning_zone, duration_minutes, mode, location, meeting_url, status, created_at, updated_at)
          VALUES ('legacy-meetup', 'garden', 'garden-al', 'once', 'legacy', 'Walk', '', 100, 'UTC', 60, 'in-person', 'Garden', '', 'confirmed', 0, 0);
        INSERT INTO chat_message (id, community_id, feed, author_id, create_operation_key, create_fingerprint, sequence, created_at, updated_at)
          VALUES ('old-message', 'garden', 'community', 'garden-al', 'sent', 'old', 1, 0, 0);
        INSERT INTO chat_message_report (id, community_id, feed, message_id, message_version, reporter_id, reported_id,
          audience, operation_key, fingerprint, evidence_text, submitted_at, expires_at)
          VALUES ('old-report', 'garden', 'community', 'old-message', 1, 'garden-bea', 'garden-al',
          'staff', 'reported', 'old', 'Existing evidence', 0, 9999999999999);
        INSERT INTO chat_daily_roundup_settings (community_id, hour, revision) VALUES ('garden', 9, 2);
        INSERT INTO chat_message (id, community_id, feed, author_id, create_operation_key, create_fingerprint, sequence, created_at, updated_at,
          daily_roundup_day, daily_roundup_ends_at, daily_roundup)
          VALUES ('old-roundup', 'garden', 'community', 'garden-al', 'roundup', 'roundup', 2, 1797238800000, 1797238800000,
          '2026-12-14', 1797292800000, '{"kind":"daily-roundup","date":"2026-12-14","timeZone":"UTC","endsAt":"2026-12-15T00:00:00.000Z","meetups":[],"quickInvites":[],"idea":null}');
        INSERT INTO meetup_series (id, community_id, organizer_id, planning_zone, next_ordinal)
          VALUES ('garden-series', 'garden', 'garden-al', 'UTC', 1);
        UPDATE meetup SET series_id = 'garden-series', series_ordinal = 0 WHERE id = 'legacy-meetup';
        INSERT INTO staff_access_log (id, staff_account_id, report_id, action, created_at)
          VALUES ('staff-reviewed', 'staff', 'old-report', 'view', 0);
      `);
      priorTriggers = triggers(sqlite);
      expect(sqlite.pragma("foreign_key_check")).toEqual([]);
    } finally {
      sqlite.close();
    }
    const upgraded = openDatabase(path);
    const fresh = openDatabase(":memory:");
    try {
      expect(upgraded.db.select().from(meetup).get()).toMatchObject({
        id: "legacy-meetup", status: "confirmed", photosOpen: true, seriesId: "garden-series", seriesOrdinal: 0,
      });
      expect(upgraded.db.select().from(chatDailyRoundupSettings).get()).toEqual({ communityId: "garden", hour: 9, revision: 2 });
      expect(upgraded.db.select().from(chatMessage).where(eq(chatMessage.id, "old-roundup")).get()).toMatchObject({
        dailyRoundupDay: "2026-12-14", dailyRoundup: { kind: "daily-roundup", timeZone: "UTC", meetups: [] }, meetupPhotoId: null,
      });
      expect(upgraded.db.select().from(meetupSeries).get()).toMatchObject({ id: "garden-series", nextOrdinal: 1 });
      expect(() => upgraded.db.update(meetup).set({ seriesOrdinal: 1 }).where(eq(meetup.id, "legacy-meetup")).run())
        .toThrow("Meetup series identity is immutable");
      expect(() => upgraded.db.update(meetupSeries).set({ communityId: "other" }).where(eq(meetupSeries.id, "garden-series")).run())
        .toThrow("Meetup series community is immutable");
      expect(upgraded.db.select().from(chatMessageReport).get()).toMatchObject({ id: "old-report", evidenceText: "Existing evidence" });
      expect(upgraded.db.select().from(staffAccessLog).get()).toMatchObject({ reportId: "old-report", meetupPhotoReportId: null });
      expect(upgraded.db.select().from(meetupPhoto).all()).toEqual([]);
      expect(upgraded.db.select().from(meetupPhotoReport).all()).toEqual([]);
      expect(priorTriggers).toHaveLength(7);
      expect(triggers(upgraded.db.$client)).toEqual(priorTriggers);
      expect(triggers(fresh.db.$client)).toEqual(priorTriggers);
      expect(catalog(upgraded.db.$client)).toEqual(catalog(fresh.db.$client));
      expect(fresh.db.$client.pragma("integrity_check")).toEqual([{ integrity_check: "ok" }]);
      expect(fresh.db.$client.pragma("foreign_key_check")).toEqual([]);
      expect(upgraded.db.$client.pragma("integrity_check")).toEqual([{ integrity_check: "ok" }]);
      expect(upgraded.db.$client.pragma("foreign_key_check")).toEqual([]);
      expect(() => upgraded.db.insert(meetupPhoto).values({
        id: "wrong-community", meetupId: "legacy-meetup", communityId: "other", uploaderId: "garden-al", createdAt: new Date(),
      }).run()).toThrow(/FOREIGN KEY constraint failed/);
      expect(() => upgraded.db.insert(staffAccessLog).values({
        id: "wrong-report", staffAccountId: "staff", meetupPhotoReportId: "missing", action: "view", createdAt: new Date(),
      }).run()).toThrow(/FOREIGN KEY constraint failed/);
      expect(upgraded.db.select().from(communityActivity).all()).toEqual([]);
      upgraded.db.update(membership).set({ displayName: "Bea Reyes" }).where(eq(membership.id, "garden-bea")).run();
      expect(upgraded.db.select().from(communityActivity).all()).toMatchObject([
        { kind: "name-changed", subjectName: "Bea Reyes", previousName: "Bea" },
      ]);
      expect(upgraded.db.select().from(pushJob).all()).toEqual([]);
      expect(upgraded.db.select().from(quickInvitePushEvent).all()).toEqual([]);
    } finally {
      fresh.close();
      upgraded.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
