import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Sqlite from "better-sqlite3";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { expect, it } from "vitest";
import { openDatabase } from "../db/database.js";

const triggers = (db: Sqlite.Database) => db.prepare("SELECT name, sql FROM sqlite_schema WHERE type = 'trigger' AND name <> 'meetup_welcome_blocked_pair' ORDER BY name").all();

it("upgrades populated memberships without losing history, settings, or the prior trigger definitions", () => {
  const directory = mkdtempSync(join(tmpdir(), "folkstead-member-removal-upgrade-"));
  const path = join(directory, "legacy.sqlite");
  try {
    const sqlite = new Sqlite(path);
    let priorTriggers: unknown[];
    try {
      sqlite.pragma("foreign_keys = ON");
      sqlite.exec("CREATE TABLE __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)");
      const record = sqlite.prepare("INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)");
      for (const migration of readMigrationFiles({ migrationsFolder: "apps/api/migrations" })) {
        if (migration.sql.some((statement) => statement.includes("membership_detached"))) break;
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
          VALUES ('message', 'garden', 'community', 'garden-bea', 'once', 'test', 1, 0, 0);
        INSERT INTO notification_preference (membership_id, detail, muted) VALUES ('garden-bea', 'private', 1);
        INSERT INTO community_activity (id, community_id, created_at, kind, actor_id, actor_name, subject_id, subject_name)
          VALUES (1, 'garden', 0, 'member-joined', 'garden-bea', 'Bea', 'garden-bea', 'Bea');
        INSERT INTO meetup_series (id, community_id, organizer_id, planning_zone, next_ordinal)
          VALUES ('garden-series', 'garden', 'garden-bea', 'UTC', 1);
        INSERT INTO meetup (id, community_id, organizer_id, create_operation_key, create_fingerprint, title, description,
          start_at, planning_zone, duration_minutes, mode, location, meeting_url, status, created_at, updated_at, series_id, series_ordinal)
          VALUES ('walk', 'garden', 'garden-bea', 'once', 'fixture', 'Walk', '', 100, 'UTC', 60, 'in-person', 'Garden', '',
            'confirmed', 0, 0, 'garden-series', 0);
        INSERT INTO meetup_welcome_offer (id, community_id, meetup_id, member_id, proposal_revision)
          VALUES ('offer', 'garden', 'walk', 'garden-bea', 1);
        INSERT INTO meetup_welcome_request (id, community_id, meetup_id, requester_id, volunteer_id, proposal_revision, status, created_at)
          VALUES ('welcome', 'garden', 'walk', 'garden-al', 'garden-bea', 1, 'pending', 0);
        INSERT INTO session (id, user_id, token, expires_at, created_at, updated_at)
          VALUES ('session', 'bea', 'synthetic-session', 1000, 0, 0);
        INSERT INTO push_device (id, account_id, session_id, endpoint, p256dh, auth, quiet_from, quiet_until)
          VALUES ('device', 'bea', 'session', 'https://fixture.example.test/push', 'synthetic', 'synthetic', '22:00', '06:00');
        INSERT INTO push_job (id, category, community_id, recipient_id, actor_id, device_id, message_id, expires_at, available_at)
          VALUES ('job', 'direct-message', 'garden', 'garden-bea', 'garden-al', 'device', 'message', 1000, 0);
        INSERT INTO community_password_reset (subject_id, community_id, actor_id, actor_version, subject_version, token_hash, expires_at)
          VALUES ('garden-bea', 'garden', 'garden-al', 0, 0, 'synthetic-reset-hash', 1000);
        INSERT INTO chat_photo (id, community_id, uploader_id, operation_key, fingerprint, storage_key, width, height, place,
          message_id, created_at, retain_until)
          VALUES ('photo', 'garden', 'garden-bea', 'upload', 'fixture', 'synthetic-photo-key', 32, 16, 'meetup', 'photo', 0, 1000);
        INSERT INTO meetup_photo (id, community_id, meetup_id, uploader_id, created_at)
          VALUES ('photo', 'garden', 'walk', 'garden-bea', 0);
        INSERT INTO meetup_photo_report (id, community_id, photo_id, reporter_id, reported_id, audience, operation_key,
          fingerprint, meetup_title, evidence_photo_id, submitted_at, expires_at)
          VALUES ('report', 'garden', 'photo', 'garden-al', 'garden-bea', 'owners', 'report', 'fixture', 'Walk', 'photo', 0, 1000);
      `);
      priorTriggers = triggers(sqlite);
      expect(priorTriggers).toHaveLength(7);
      expect(sqlite.pragma("foreign_key_check")).toEqual([]);
    } finally {
      sqlite.close();
    }

    const upgraded = openDatabase(path);
    const fresh = openDatabase(":memory:");
    try {
      const client = upgraded.db.$client;
      expect(client.pragma("foreign_keys", { simple: true })).toBe(1);
      expect(client.pragma("foreign_key_check")).toEqual([]);
      expect(client.pragma("integrity_check")).toEqual([{ integrity_check: "ok" }]);
      expect(triggers(client)).toEqual(priorTriggers);
      expect(triggers(fresh.db.$client)).toEqual(priorTriggers);
      expect(client.prepare("SELECT author_id FROM chat_message").all()).toEqual([{ author_id: "garden-bea" }]);
      expect(client.prepare("SELECT id, last_active_on FROM membership ORDER BY id").all())
        .toEqual([{ id: "garden-al", last_active_on: null }, { id: "garden-bea", last_active_on: null }]);
      expect(client.prepare("SELECT membership_id, muted FROM notification_preference").all()).toEqual([{ membership_id: "garden-bea", muted: 1 }]);
      expect(client.prepare("SELECT id, organizer_id, series_id, series_ordinal FROM meetup").all())
        .toEqual([{ id: "walk", organizer_id: "garden-bea", series_id: "garden-series", series_ordinal: 0 }]);
      expect(() => client.exec("UPDATE meetup SET series_ordinal = 1 WHERE id = 'walk'")).toThrow("Meetup series identity is immutable");
      expect(client.prepare("SELECT status FROM meetup_welcome_request").all()).toEqual([{ status: "pending" }]);
      expect(client.prepare("SELECT id FROM meetup_welcome_offer").all()).toEqual([{ id: "offer" }]);
      expect(client.prepare("SELECT id, quiet_from FROM push_device").all()).toEqual([{ id: "device", quiet_from: "22:00" }]);
      expect(client.prepare("SELECT id, recipient_id FROM push_job").all()).toEqual([{ id: "job", recipient_id: "garden-bea" }]);
      expect(client.prepare("SELECT subject_id FROM community_password_reset").all()).toEqual([{ subject_id: "garden-bea" }]);
      expect(client.prepare("SELECT id, uploader_id, removed_at FROM meetup_photo").all())
        .toEqual([{ id: "photo", uploader_id: "garden-bea", removed_at: null }]);
      expect(client.prepare("SELECT reported_id, audience, evidence_photo_id FROM meetup_photo_report").all())
        .toEqual([{ reported_id: "garden-bea", audience: "owners", evidence_photo_id: "photo" }]);
      expect(client.prepare("SELECT retain_until FROM chat_photo").all()).toEqual([{ retain_until: 1000 }]);
      client.exec("UPDATE membership SET display_name = 'Béa' WHERE id = 'garden-bea'");
      expect(client.prepare("SELECT kind, subject_name FROM community_activity ORDER BY id").all()).toEqual([
        { kind: "member-joined", subject_name: "Bea" }, { kind: "name-changed", subject_name: "Béa" },
      ]);
      expect(() => client.exec("UPDATE membership SET account_id = NULL WHERE id = 'garden-bea'")).toThrow("membership_detached");
      client.exec("UPDATE membership SET status = 'revoked', display_name = 'Former member', account_id = NULL WHERE id = 'garden-bea'");
      expect(client.prepare("SELECT status FROM meetup_welcome_request").all()).toEqual([{ status: "ended" }]);
      expect(client.prepare("SELECT id FROM meetup_welcome_offer").all()).toEqual([]);
      client.exec("INSERT INTO membership (id, community_id, account_id, display_name, role, created_at) VALUES ('new-bea', 'garden', 'bea', 'Bea', 'member', 1)");
      expect(client.pragma("foreign_key_check")).toEqual([]);
    } finally {
      fresh.close();
      upgraded.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
