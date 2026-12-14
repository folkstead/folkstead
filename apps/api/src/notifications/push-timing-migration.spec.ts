import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Sqlite from "better-sqlite3";
import { eq } from "drizzle-orm";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { expect, it } from "vitest";
import { z } from "zod";
import { openDatabase } from "../db/database.js";
import { session } from "../db/schema/auth.js";
import { chatPushEvent, dailyCheckIn, dailyCheckInOccurrence, notificationPreference, pushDevice, pushJob, quickInvitePushEvent } from "../db/schema/notifications.js";

const migrationsFolder = "apps/api/migrations";
const triggers = (sqlite: Sqlite.Database) => sqlite.prepare(
  "SELECT name, sql FROM sqlite_schema WHERE type = 'trigger' ORDER BY name",
).all();

it.each(["fresh", "before-timing", "before-chat-categories", "before-check-ins"] as const)("keeps device and queue integrity on %s", (mode) => {
  const directory = mkdtempSync(join(tmpdir(), "folkstead-push-timing-"));
  const path = join(directory, "device.sqlite");
  let priorTriggers: unknown[] | undefined;
  const chatWasAvailable = mode === "before-check-ins";
  const quickInvitesWereAvailable = chatWasAvailable || mode === "before-chat-categories";
  try {
    if (mode !== "fresh") {
      const journal = z.object({ entries: z.array(z.object({ tag: z.string() })) });
      const { entries } = journal.parse(JSON.parse(readFileSync(join(migrationsFolder, "meta/_journal.json"), "utf8")));
      const target = mode === "before-timing" ? "_device_notification_timing"
        : chatWasAvailable ? "_daily_check_ins" : "_chat_notification_categories";
      const migration = entries.findIndex(({ tag }) => tag.endsWith(target));
      expect(migration).toBeGreaterThan(0);
      const sqlite = new Sqlite(path);
      try {
        sqlite.pragma("foreign_keys = ON");
        sqlite.exec("CREATE TABLE __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)");
        const record = sqlite.prepare("INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)");
        for (const { sql, hash, folderMillis } of readMigrationFiles({ migrationsFolder }).slice(0, migration)) {
          for (const statement of sql) sqlite.exec(statement);
          record.run(hash, folderMillis);
        }
        seed(sqlite);
        if (quickInvitesWereAvailable) {
          sqlite.exec(`UPDATE push_device SET quick_invites = 1, time_zone = 'UTC', quiet_from = '22:00',
            quiet_until = '08:00', paused_until = 3600000, timing_revision = 3`);
          priorTriggers = triggers(sqlite);
        }
        if (chatWasAvailable) seedPriorReferences(sqlite);
      } finally {
        sqlite.close();
      }
    }

    const database = openDatabase(path);
    try {
      if (mode === "fresh") seed(database.db.$client);
      const read = () => database.db.select().from(pushDevice).get();
      const jobs = () => database.db.select({ id: pushJob.id, category: pushJob.category, messageId: pushJob.messageId })
        .from(pushJob).orderBy(pushJob.id).all();
      expect(read()).toMatchObject({
        id: "device", accountId: "alice", sessionId: "session", expiresAt: null, endpoint: "fake-endpoint",
        p256dh: "fake-key", auth: "fake-auth",
        quietFrom: quickInvitesWereAvailable ? "22:00" : null, quietUntil: quickInvitesWereAvailable ? "08:00" : null,
        pausedUntil: quickInvitesWereAvailable ? new Date(3_600_000) : null,
        directMessages: true, quickInvites: quickInvitesWereAvailable,
        timeZone: quickInvitesWereAvailable ? "UTC" : null, timingRevision: quickInvitesWereAvailable ? 3 : 0,
        communityChat: chatWasAvailable, announcements: chatWasAvailable, reactions: chatWasAvailable,
        checkInFirst: null, checkInSecond: null, checkInSince: null,
      });
      expect(database.db.select().from(notificationPreference).get()).toMatchObject({
        muted: true, detail: "names", chatMuted: chatWasAvailable, announcementsMuted: chatWasAvailable,
      });
      const priorJobs = [{ id: "job", category: "direct-message", messageId: "message" }];
      if (chatWasAvailable) priorJobs.push(
        { id: "job-chat", category: "community-chat", messageId: "chat-before" },
        { id: "job-invite", category: "quick-invite", messageId: "invite-before" },
      );
      expect(jobs()).toEqual(priorJobs);
      expect(database.db.select().from(dailyCheckIn).all()).toEqual([]);
      expect(database.db.select().from(dailyCheckInOccurrence).all()).toEqual([]);
      const scope = { communityId: "garden", recipientId: "recipient", actorId: "sender", deviceId: "device", expiresAt: new Date(3_600_000) };
      if (chatWasAvailable) {
        expect(database.db.select().from(chatPushEvent).all()).toEqual([{
          ...scope, id: "chat-before", place: "community", category: "community-chat", messageId: "post", timingRevision: 3, emoji: null,
        }]);
        expect(database.db.select().from(quickInvitePushEvent).all()).toEqual([{
          ...scope, id: "invite-before", inviteId: "invite", inviteVersion: 1, kind: "posted",
        }]);
      }
      if (priorTriggers) {
        expect(priorTriggers.length).toBeGreaterThan(0);
        expect(triggers(database.db.$client)).toEqual(priorTriggers);
        const fresh = openDatabase(":memory:");
        try {
          expect(triggers(fresh.db.$client)).toEqual(priorTriggers);
        } finally {
          fresh.close();
        }
      }
      database.db.insert(chatPushEvent).values({
        id: "chat-event", communityId: "garden", messageId: "message", deviceId: "device", recipientId: "recipient", actorId: "sender",
        place: "community", category: "community-chat", timingRevision: 0, expiresAt: new Date(3_600_000),
      }).run();
      const timing = { timeZone: "America/Los_Angeles", quietFrom: "22:00", quietUntil: "08:00", pausedUntil: new Date(3_600_000), timingRevision: 1 };
      database.db.update(pushDevice).set(timing).where(eq(pushDevice.id, "device")).run();
      expect(read()).toMatchObject(timing);
      expect(() => database.db.insert(pushDevice).values({
        id: "other-device", accountId: "alice", sessionId: "session", endpoint: "another-endpoint", p256dh: "fake-key", auth: "fake-auth",
      }).run()).toThrow("UNIQUE constraint failed: push_device.session_id");
      expect(database.db.$client.pragma("foreign_key_check")).toEqual([]);
      database.db.delete(session).where(eq(session.id, "session")).run();
      expect(read()).toBeUndefined();
      expect(jobs()).toEqual([]);
      expect(database.db.select().from(chatPushEvent).all()).toEqual([]);
      expect(database.db.select().from(quickInvitePushEvent).all()).toEqual([]);
    } finally {
      database.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

function seed(sqlite: Sqlite.Database) {
  sqlite.exec(`
    INSERT INTO community (id, slug, name, purpose, guidelines, theme, created_at)
      VALUES ('garden', 'garden', 'Garden', 'Grow together', 'Be kind', 'grove', 0);
    INSERT INTO user (id, name, email, created_at, updated_at)
      VALUES ('alice', 'Alice', 'alice@example.test', 0, 0), ('bob', 'Bob', 'bob@example.test', 0, 0);
    INSERT INTO membership (id, community_id, account_id, display_name, role, created_at)
      VALUES ('recipient', 'garden', 'alice', 'Alice', 'owner', 0), ('sender', 'garden', 'bob', 'Bob', 'member', 0);
    INSERT INTO session (id, expires_at, token, created_at, updated_at, user_id)
      VALUES ('session', 7200000, 'fake-session', 0, 0, 'alice');
    INSERT INTO push_device (id, account_id, session_id, endpoint, p256dh, auth)
      VALUES ('device', 'alice', 'session', 'fake-endpoint', 'fake-key', 'fake-auth');
    INSERT INTO notification_preference (membership_id, muted, detail)
      VALUES ('recipient', 1, 'names');
    INSERT INTO push_job (id, category, community_id, recipient_id, actor_id, device_id, message_id, expires_at, available_at)
      VALUES ('job', 'direct-message', 'garden', 'recipient', 'sender', 'device', 'message', 3600000, 0);
  `);
}

// Only the columns available at the 0069 boundary are used to construct this database.
function seedPriorReferences(sqlite: Sqlite.Database) {
  sqlite.exec(`
    UPDATE push_device SET community_chat = 1, announcements = 1, reactions = 1;
    UPDATE notification_preference SET chat_muted = 1, announcements_muted = 1;
    INSERT INTO quick_invite (id, community_id, organizer_id, create_operation_key, create_fingerprint, title, start_at, mode, place, address)
      VALUES ('invite', 'garden', 'sender', 'operation', 'fingerprint', 'Meet in the park', 3600000, 'in-person', 'Park', '');
    INSERT INTO quick_invite_push_event (id, community_id, invite_id, invite_version, device_id, recipient_id, actor_id, kind, expires_at)
      VALUES ('invite-before', 'garden', 'invite', 1, 'device', 'recipient', 'sender', 'posted', 3600000);
    INSERT INTO chat_push_event (id, community_id, message_id, device_id, recipient_id, actor_id, place, category, timing_revision, expires_at)
      VALUES ('chat-before', 'garden', 'post', 'device', 'recipient', 'sender', 'community', 'community-chat', 3, 3600000);
    INSERT INTO push_job (id, category, community_id, recipient_id, actor_id, device_id, message_id, expires_at, available_at)
      VALUES ('job-chat', 'community-chat', 'garden', 'recipient', 'sender', 'device', 'chat-before', 3600000, 0),
             ('job-invite', 'quick-invite', 'garden', 'recipient', 'sender', 'device', 'invite-before', 3600000, 0);
  `);
}
