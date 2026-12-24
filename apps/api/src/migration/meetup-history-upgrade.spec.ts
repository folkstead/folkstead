import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { preChatAlertDeviceColumns } from "../testing/pre-chat-alert-device.js";
import { preNameSharingRsvpColumns } from "../testing/pre-name-sharing-rsvp.js";
import { seedPreActivityIdentities, seedPreActivityMembership, preSetupUserColumns, seedPreSetupUser } from "../testing/pre-activity-membership.js";
import Sqlite from "better-sqlite3";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { expect, it } from "vitest";
import { z } from "zod";
import { comparableDisplayName } from "#platform/api";
import { loadMeetupSeriesSchedule, projectMeetupSeries } from "#meetups/api";
import * as platformSchema from "#platform/api/schema";
import { openDatabase } from "../db/database.js";
import type { AppDatabase } from "../db/database.js";
import * as schema from "../db/schema.js";
import { importIdentities } from "./import-identities.js";
import { resolveImportedMeetupSeriesId } from "./import-meetup-series.js";
import { resolveImportedMeetupId } from "./import-meetups.js";
import { fixtureInstant, identityFixture } from "./synthetic-fixtures.js";
import { meetupHistoryFixture, meetupSeriesFixture } from "./synthetic-meetups.js";

const { communityActivity, membership, user, passkey } = platformSchema;
const {
  account, communityPasswordReset, meetup, meetupRsvp, meetupWelcomeOffer, meetupWelcomeRequest, pushDevice,
  meetupSeries, meetupSeriesRule, pushJob, quickInvite, quickInvitePushEvent, session, virtueCrewIdentity, virtueCrewMeetup,
} = schema;

function migrateUntil(sqlite: Sqlite.Database, suffix: string) {
  const migrationsFolder = "apps/api/migrations";
  const journal = z.object({ entries: z.array(z.object({ tag: z.string() })) });
  const { entries } = journal.parse(JSON.parse(readFileSync(join(migrationsFolder, "meta/_journal.json"), "utf8")));
  const upgrade = entries.findIndex(({ tag }) => tag.endsWith(suffix));
  expect(upgrade).toBeGreaterThan(0);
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
}

function triggers(sqlite: Sqlite.Database) {
  return sqlite.prepare("SELECT name, sql FROM sqlite_schema WHERE type = 'trigger' AND name <> 'meetup_welcome_blocked_pair' ORDER BY name").all();
}

function existingRows(db: AppDatabase) {
  return {
    owner: db.select(preSetupUserColumns).from(user).where(eq(user.id, "owner")).get(),
    credentials: db.select().from(account).all(), passkeys: db.select().from(passkey).all(),
    sessions: db.select().from(session).all(), resets: db.select().from(communityPasswordReset).all(),
    meetup: db.get(sql`SELECT id, community_id, organizer_id, create_operation_key, create_fingerprint, title, description,
      start_at, planning_zone, duration_minutes, mode, location, meeting_url, arrival_note, status, version, proposal_revision,
      created_at, updated_at FROM meetup WHERE id = 'garden-meetup'`),
    replies: db.select(preNameSharingRsvpColumns).from(meetupRsvp).where(eq(meetupRsvp.communityId, "garden")).all(),
    offers: db.select().from(meetupWelcomeOffer).all(), greetings: db.select().from(meetupWelcomeRequest).all(),
    activity: db.select().from(communityActivity).all(), devices: db.select(preChatAlertDeviceColumns).from(pushDevice).all(),
    jobs: db.select().from(pushJob).all(), inviteEvents: db.select().from(quickInvitePushEvent).all(),
  };
}

function seedExistingRows(db: AppDatabase) {
  const communityId = "garden";
  const meetupId = "garden-meetup";
  const organizerId = "garden-owner";
  const memberId = "garden-willow";
  const timestamps = { createdAt: fixtureInstant, updatedAt: fixtureInstant };
  const expiresAt = new Date("2026-01-06T12:00:00.000Z");
  db.insert(platformSchema.community).values({
    id: communityId, slug: communityId, name: "Garden", purpose: "Grow together", guidelines: "Be kind",
    theme: "grove", emailPolicy: "no-email-required", createdAt: fixtureInstant,
  }).run();
  seedPreSetupUser(db, { ...timestamps, id: "owner", name: "Owner", email: "owner@example.test", emailVerified: true });
  seedPreSetupUser(db, { ...timestamps, id: "willow", name: "Willow", username: "willow", email: "willow@folkstead.placeholder.invalid", emailFree: true });
  seedPreActivityMembership(db, {
    id: organizerId, accountId: "owner", communityId, displayName: "Owner", role: "owner", createdAt: fixtureInstant,
  });
  seedPreActivityMembership(db, {
    id: memberId, accountId: "willow", communityId, displayName: "Willow", role: "member", createdAt: fixtureInstant,
  });
  db.insert(account).values({ ...timestamps, id: "willow-password", accountId: "willow", userId: "willow", providerId: "credential", password: "synthetic-hash" }).run();
  db.insert(passkey).values({ id: "owner-key", userId: "owner", credentialID: "synthetic-key", publicKey: "synthetic-key", counter: 0, deviceType: "singleDevice", backedUp: false }).run();
  db.insert(session).values({ ...timestamps, id: "owner-session", userId: "owner", token: "synthetic-session", expiresAt }).run();
  db.insert(communityPasswordReset).values({ communityId, actorId: organizerId, subjectId: memberId, actorVersion: 1, subjectVersion: 1, tokenHash: "synthetic-reset", expiresAt }).run();
  db.run(sql`INSERT INTO meetup (id, community_id, organizer_id, create_operation_key, create_fingerprint,
    title, description, start_at, planning_zone, duration_minutes, mode, location, meeting_url, status, proposal_revision, created_at, updated_at)
    VALUES (${meetupId}, ${communityId}, ${organizerId}, 'existing-meetup', 'synthetic', 'Garden Meetup', '', ${expiresAt.getTime()},
      'UTC', 45, 'in-person', 'Garden', '', 'confirmed', 4, ${fixtureInstant.getTime()}, ${fixtureInstant.getTime()})`);
  db.run(sql`INSERT INTO meetup_rsvp (community_id, meetup_id, member_id, proposal_revision, answer, participation_mode, version)
    VALUES (${communityId}, ${meetupId}, ${memberId}, 4, 'yes', 'in-person', 1)`);
  db.insert(meetupWelcomeOffer).values({ id: "garden-offer", communityId, meetupId, memberId, proposalRevision: 4 }).run();
  db.insert(meetupWelcomeRequest).values({ id: "garden-greeting", communityId, meetupId, requesterId: organizerId, volunteerId: memberId,
    proposalRevision: 4, status: "accepted", createdAt: fixtureInstant,
  }).run();
  db.update(membership).set({ displayName: "Willow Grove" }).where(eq(membership.id, memberId)).run();
  db.$client.prepare(`INSERT INTO push_device (id, account_id, session_id, endpoint, p256dh, auth, time_zone,
    quiet_from, quiet_until, paused_until, timing_revision, direct_messages, quick_invites)
    VALUES ('owner-device', 'owner', 'owner-session', 'https://push.example.test/owner', 'synthetic', 'synthetic', 'UTC',
      '22:00', '08:00', ?, 3, 1, 1)`).run(expiresAt.getTime());
  db.insert(quickInvite).values({ id: "garden-invite", communityId, organizerId: memberId, createOperationKey: "existing-invite",
    createFingerprint: "synthetic", title: "Garden invite", mode: "in-person", startAt: expiresAt, place: "Garden", address: "",
  }).run();
  db.insert(quickInvitePushEvent).values({ id: "garden-event", communityId, inviteId: "garden-invite", inviteVersion: 1,
    deviceId: "owner-device", actorId: memberId, recipientId: organizerId, kind: "posted", expiresAt,
  }).run();
  db.insert(pushJob).values({ id: "garden-job", category: "quick-invite", communityId, deviceId: "owner-device", actorId: memberId,
    recipientId: organizerId, messageId: "garden-event", expiresAt, availableAt: fixtureInstant,
  }).run();
}

it("adds Meetup history to a populated database without changing prior data or outbound jobs", () => {
  const directory = mkdtempSync(join(tmpdir(), "folkstead-meetup-import-upgrade-"));
  const path = join(directory, "legacy.sqlite");
  try {
    const sqlite = new Sqlite(path);
    const setup = () => {
      try {
        migrateUntil(sqlite, "_virtue_crew_import_meetups");
        expect(sqlite.prepare("SELECT name FROM sqlite_schema WHERE name = 'virtue_crew_import_meetup'").get()).toBeUndefined();
        const db = drizzle(sqlite, { schema: { ...platformSchema, ...schema } });
        seedExistingRows(db);
        const priorCommunity = seedPreActivityIdentities(db, identityFixture("second"));
        return { before: existingRows(db), priorTriggers: triggers(sqlite), priorCommunity };
      } finally {
        sqlite.close();
      }
    };
    const { before, priorTriggers, priorCommunity } = setup();
    const { db, close } = openDatabase(path);
    try {
      expect(before.owner).toMatchObject({ status: "active", emailVerified: true, emailFree: false });
      expect(before.activity).toHaveLength(1);
      expect(before.jobs).toHaveLength(1);
      expect(priorTriggers).toHaveLength(4);
      expect(db.select().from(virtueCrewMeetup).all()).toEqual([]);
      const source = meetupHistoryFixture();
      const collision = importIdentities(db, { ...source, members: source.members.map((member) =>
        member.operator ? { ...member, username: "willow" } : member) }, "commit");
      expect(collision.outcome).toBe("refused");
      expect(collision.issues).toContainEqual({ reason: "username-collision", source: { kind: "members", id: 1 } });
      expect(existingRows(db)).toEqual(before);
      const report = importIdentities(db, source, "commit");
      if (!report.communityId) throw new Error("Expected committed Meetup history");
      expect(report.destination).toMatchObject({ meetups: 3, meetupMappings: 3, meetupReplies: 4, meetupAttendanceNoticesDue: 0, accounts: 4, credentials: 0 });
      expect(existingRows(db)).toEqual(before);
      expect(triggers(db.$client)).toEqual(expect.arrayContaining(priorTriggers));
      expect(db.select().from(virtueCrewIdentity).where(eq(virtueCrewIdentity.communityId, priorCommunity)).all()).toHaveLength(4);
      expect(resolveImportedMeetupId(db, priorCommunity, 24)).toBeUndefined();
      const mapped = resolveImportedMeetupId(db, report.communityId, 24);
      if (!mapped) throw new Error("Expected a Meetup mapping in the new community");
      expect(db.select().from(meetup).where(eq(meetup.id, mapped)).get()).toMatchObject({ communityId: report.communityId, proposalRevision: 3 });
      expect(db.select({ revision: meetupRsvp.proposalRevision }).from(meetupRsvp).where(eq(meetupRsvp.meetupId, mapped))
        .orderBy(meetupRsvp.proposalRevision).all()).toEqual([{ revision: 1 }, { revision: 3 }]);
      expect(importIdentities(db, source, "commit").issues).toContainEqual({ reason: "target-slug-exists" });
      expect(db.select().from(virtueCrewMeetup).all()).toHaveLength(3);
      db.update(membership).set({ displayName: "Willow Orchard" }).where(eq(membership.id, "garden-willow")).run();
      expect(db.select().from(communityActivity).all()).toHaveLength(2);
      db.update(membership).set({ status: "suspended" }).where(eq(membership.id, "garden-willow")).run();
      expect(db.select().from(meetupWelcomeOffer).all()).toEqual([]);
      expect(db.select().from(meetupWelcomeRequest).get()).toMatchObject({ status: "ended" });
      expect(db.$client.pragma("foreign_key_check")).toEqual([]);
    } finally {
      close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

it("adds the scoped series mapping to a populated database while preserving native rules and existing Meetup history", () => {
  const directory = mkdtempSync(join(tmpdir(), "folkstead-series-import-upgrade-"));
  const path = join(directory, "legacy.sqlite");
  try {
    const sqlite = new Sqlite(path);
    const before = (() => {
      try {
        migrateUntil(sqlite, "_virtue_crew_meetup_series");
        const db = drizzle(sqlite, { schema: { ...platformSchema, ...schema } });
        seedExistingRows(db);
        db.run(sql`INSERT INTO meetup_series (id, community_id, organizer_id, planning_zone, next_ordinal, stop_before_ordinal)
          VALUES ('garden-series', 'garden', 'garden-owner', 'America/New_York', 2, 10)`);
        const template = JSON.stringify({ title: "Garden series", description: "", mode: "in-person", location: "Garden",
          meetingUrl: "", arrivalNote: "" });
        db.run(sql`INSERT INTO meetup_series_rule
          (series_id, community_id, from_ordinal, local_start, frequency, duration_minutes, template, end_date) VALUES
          ('garden-series', 'garden', 0, '2026-01-06T12:00', 'weekly', 45, ${template}, NULL),
          ('garden-series', 'garden', 5, '2026-02-11T12:30:15.125', 'daily', 30, NULL, '2026-02-13')`);
        db.run(sql`INSERT INTO virtue_crew_import_meetup (community_id, source_id, meetup_id) VALUES ('garden', 41, 'garden-meetup')`);
        const { communityId, seriesId, fromOrdinal, localStart, frequency, durationMinutes, endDate } = meetupSeriesRule;
        const rules = db.select({ communityId, seriesId, fromOrdinal, localStart, frequency, durationMinutes, endDate,
          template: meetupSeriesRule.template }).from(meetupSeriesRule).orderBy(fromOrdinal).all();
        const projection = projectMeetupSeries({ planningZone: "America/New_York", nextOrdinal: 2, stopBeforeOrdinal: 10,
          rules, savedOrdinals: new Set(), cancelledOrdinals: new Set() }, fixtureInstant);
        expect(projection.map(({ ordinal }) => ordinal)).toEqual([2, 3, 4, 5, 6, 7]);
        return { state: existingRows(db), rules, projection, triggers: triggers(sqlite) };
      } finally {
        sqlite.close();
      }
    })();
    const { db, close } = openDatabase(path);
    try {
      const report = importIdentities(db, meetupSeriesFixture(), "commit");
      expect(report).toMatchObject({ outcome: "committed", destination: { meetupSeries: 2, meetupSeriesRules: 4, meetupReplies: 5 } });
      if (!report.communityId) throw new Error("Expected the imported community");
      expect(resolveImportedMeetupSeriesId(db, report.communityId, 8)).toBeDefined();
      expect(resolveImportedMeetupId(db, report.communityId, 41)).not.toBe("garden-meetup");
      expect(resolveImportedMeetupId(db, "garden", 41)).toBe("garden-meetup");
      expect(db.select().from(meetupSeries).where(eq(meetupSeries.id, "garden-series")).get())
        .toMatchObject({ planningZone: "America/New_York", nextOrdinal: 2, stopBeforeOrdinal: 10, firstDate: null });
      const schedule = loadMeetupSeriesSchedule(db, "garden", "garden-series");
      if (!schedule) throw new Error("Expected preserved rules");
      expect(schedule.rules).toEqual(before.rules.map((rule) => ({ ...rule, monthlyWeekday: null, monthlyPosition: null })));
      expect(projectMeetupSeries(schedule, fixtureInstant)).toEqual(before.projection);
      expect(existingRows(db)).toEqual(before.state);
      expect(triggers(db.$client)).toEqual(before.triggers);
      expect(db.$client.pragma("foreign_key_check")).toEqual([]);
    } finally {
      close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
