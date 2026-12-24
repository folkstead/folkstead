import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Sqlite from "better-sqlite3";
import { eq } from "drizzle-orm";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { expect, it } from "vitest";
import { z } from "zod";
import { meetupSeriesRule } from "#meetups/api/schema";
import { communityActivity } from "#platform/api/schema";
import { openDatabase } from "../db/database.js";
import { session } from "../db/schema/auth.js";
import { chatPushEvent, dailyCheckIn, dailyCheckInOccurrence, meetupPushEvent, notificationPreference, notificationPrompt, notificationTest, pushDevice, pushJob, quickInvitePushEvent } from "../db/schema/notifications.js";

const migrationsFolder = "apps/api/migrations";
const seriesTemplate = { title: "Reading group", description: "", mode: "in-person", location: "Library", meetingUrl: "", arrivalNote: "By the entrance" };
const auditEntry = { id: 1, communityId: "garden", createdAt: new Date(180_000), kind: "name-changed", actorId: "sender", actorName: "Bob",
  subjectId: "sender", subjectName: "Bob", previousName: "Robert", reason: null };
const triggers = (sqlite: Sqlite.Database) => sqlite.prepare(
  "SELECT name, sql FROM sqlite_schema WHERE type = 'trigger' AND name <> 'meetup_welcome_blocked_pair' ORDER BY name",
).all();

it.each(["fresh", "before-timing", "before-chat-categories", "before-check-ins", "before-meetup-alerts", "before-series-templates", "before-prompts"] as const)("keeps device and queue integrity on %s", (mode) => {
  const directory = mkdtempSync(join(tmpdir(), "folkstead-push-timing-"));
  const path = join(directory, "device.sqlite");
  let priorTriggers: unknown[] | undefined;
  const meetupAlertsWereAvailable = mode === "before-series-templates" || mode === "before-prompts";
  const checkInsWereAvailable = meetupAlertsWereAvailable || mode === "before-meetup-alerts";
  const chatWasAvailable = checkInsWereAvailable || mode === "before-check-ins";
  const quickInvitesWereAvailable = chatWasAvailable || mode === "before-chat-categories";
  try {
    if (mode !== "fresh") {
      const journal = z.object({ entries: z.array(z.object({ tag: z.string() })) });
      const { entries } = journal.parse(JSON.parse(readFileSync(join(migrationsFolder, "meta/_journal.json"), "utf8")));
      const target = {
        "before-timing": "_device_notification_timing",
        "before-chat-categories": "_chat_notification_categories",
        "before-check-ins": "_daily_check_ins",
        "before-meetup-alerts": "_meetup_notifications",
        "before-series-templates": "_meetup_series_templates",
        "before-prompts": "_notification_prompts_and_tests",
      }[mode];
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
        if (checkInsWereAvailable) seedPriorCheckIn(sqlite);
        if (meetupAlertsWereAvailable) seedPriorMeetupAlert(sqlite);
        if (mode === "before-prompts") {
          sqlite.prepare("UPDATE meetup_series_rule SET template = ?").run(JSON.stringify(seriesTemplate));
          sqlite.prepare(`INSERT INTO community_activity (id, community_id, created_at, kind, actor_id, actor_name, subject_id, subject_name, previous_name)
            VALUES (1, 'garden', 180000, 'name-changed', 'sender', 'Bob', 'sender', 'Bob', 'Robert')`).run();
        }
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
        checkInFirst: checkInsWereAvailable ? "09:15" : null, checkInSecond: checkInsWereAvailable ? "19:45" : null,
        checkInSince: checkInsWereAvailable ? new Date(1_000) : null,
        meetupInvitations: false, meetupChanges: meetupAlertsWereAvailable, meetupReplies: false,
        meetupReminders: meetupAlertsWereAvailable, meetupReminderMinutes: meetupAlertsWereAvailable ? 30 : 60,
      });
      expect(database.db.select().from(notificationPreference).get()).toMatchObject({
        muted: true, detail: "names", chatMuted: chatWasAvailable, announcementsMuted: chatWasAvailable,
      });
      const priorJobs = [{ id: "job", category: "direct-message", messageId: "message" }];
      if (checkInsWereAvailable) priorJobs.push({ id: "job-check-in", category: "daily-check-in", messageId: "check-in-before" });
      if (meetupAlertsWereAvailable) priorJobs.push({ id: "job-meetup", category: "meetup", messageId: "meetup-before" });
      if (chatWasAvailable) priorJobs.push(
        { id: "job-chat", category: "community-chat", messageId: "chat-before" },
        { id: "job-invite", category: "quick-invite", messageId: "invite-before" },
      );
      expect(jobs()).toEqual(priorJobs.sort((a, b) => a.id.localeCompare(b.id)));
      expect(database.db.select().from(dailyCheckIn).all()).toEqual(checkInsWereAvailable ? [{
        communityId: "garden", title: "Garden check-in", message: "How is your garden today?", enabledSince: new Date(1_000),
      }] : []);
      expect(database.db.select().from(dailyCheckInOccurrence).all()).toEqual(checkInsWereAvailable ? [{
        id: "check-in-before", sessionId: "session", communityId: "garden", recipientId: "recipient", deviceId: "device",
        localDate: "1970-01-01", slot: 0, dueAt: new Date(3_600_000), timeZone: "UTC", timingRevision: 3, issued: true, displayed: false,
      }] : []);
      const scope = { communityId: "garden", recipientId: "recipient", actorId: "sender", deviceId: "device", expiresAt: new Date(3_600_000) };
      expect(database.db.select().from(meetupPushEvent).all()).toEqual(meetupAlertsWereAvailable ? [{
        ...scope, id: "meetup-before", meetupId: "date", ballotId: null, kind: "reminder", proposalRevision: 2,
        meetupVersion: 3, replyActors: null, dueAt: new Date(1_800_000), revoked: false,
      }] : []);
      if (meetupAlertsWereAvailable) expect(database.db.select().from(meetupSeriesRule).all()).toEqual([{
        communityId: "garden", seriesId: "series", fromOrdinal: 0, localStart: "1970-01-01T01:00", frequency: "daily",
        monthlyWeekday: null, monthlyPosition: null,
        durationMinutes: 60, endDate: null, template: mode === "before-prompts" ? seriesTemplate : null,
      }]);
      if (mode === "before-prompts") expect(database.db.select().from(communityActivity).all()).toEqual([auditEntry]);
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
      database.db.insert(notificationPrompt).values({ memberId: "recipient", claimedAt: new Date(0) }).run();
      database.db.insert(notificationTest).values({ id: "test", communityId: "garden", recipientId: "recipient", actorId: "sender",
        actorVersion: 0, recipientVersion: 0, deviceId: "device", timingRevision: 0, expiresAt: new Date(3_600_000) }).run();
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
      expect(database.db.select().from(dailyCheckInOccurrence).all()).toEqual([]);
      expect(database.db.select().from(meetupPushEvent).all()).toEqual([]);
      expect(database.db.select().from(notificationPrompt).get()).toMatchObject({ memberId: "recipient", claimedAt: new Date(0) });
      expect(database.db.select().from(notificationTest).get()).toMatchObject({ id: "test", deviceId: null });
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

function seedPriorCheckIn(sqlite: Sqlite.Database) {
  sqlite.exec(`
    UPDATE push_device SET check_in_first = '09:15', check_in_second = '19:45', check_in_since = 1000;
    INSERT INTO daily_check_in (community_id, title, message, enabled_since)
      VALUES ('garden', 'Garden check-in', 'How is your garden today?', 1000);
    INSERT INTO daily_check_in_occurrence (id, session_id, community_id, recipient_id, device_id, local_date, slot, due_at, time_zone, timing_revision, issued)
      VALUES ('check-in-before', 'session', 'garden', 'recipient', 'device', '1970-01-01', 0, 3600000, 'UTC', 3, 1);
    INSERT INTO push_job (id, category, community_id, recipient_id, actor_id, device_id, message_id, expires_at, available_at)
      VALUES ('job-check-in', 'daily-check-in', 'garden', 'recipient', 'recipient', 'device', 'check-in-before', 3660000, 3600000);
  `);
}

function seedPriorMeetupAlert(sqlite: Sqlite.Database) {
  sqlite.exec(`
    UPDATE push_device SET meetup_changes = 1, meetup_reminders = 1, meetup_reminder_minutes = 30;
    INSERT INTO meetup_series (id, community_id, organizer_id, planning_zone) VALUES ('series', 'garden', 'sender', 'UTC');
    INSERT INTO meetup_series_rule (community_id, series_id, from_ordinal, local_start, frequency, duration_minutes)
      VALUES ('garden', 'series', 0, '1970-01-01T01:00', 'daily', 60);
    INSERT INTO meetup (id, community_id, organizer_id, create_operation_key, create_fingerprint, title, description, start_at,
      planning_zone, duration_minutes, mode, location, meeting_url, status, version, proposal_revision, created_at, updated_at,
      series_id, series_ordinal)
      VALUES ('date', 'garden', 'sender', 'test-create', 'test-fingerprint', 'Reading group', '', 3600000, 'UTC',
        60, 'in-person', 'Library', '', 'confirmed', 3, 2, 0, 0, 'series', 0);
    INSERT INTO meetup_rsvp (community_id, meetup_id, member_id, proposal_revision, answer, participation_mode, version)
      VALUES ('garden', 'date', 'recipient', 2, 'yes', 'in-person', 1);
    INSERT INTO meetup_push_event (id, community_id, meetup_id, device_id, actor_id, recipient_id, kind, proposal_revision,
      meetup_version, due_at, expires_at) VALUES ('meetup-before', 'garden', 'date', 'device', 'sender', 'recipient',
        'reminder', 2, 3, 1800000, 3600000);
    INSERT INTO push_job (id, category, community_id, recipient_id, actor_id, device_id, message_id, expires_at, available_at)
      VALUES ('job-meetup', 'meetup', 'garden', 'recipient', 'sender', 'device', 'meetup-before', 3600000, 1800000);
  `);
}
