import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { preChatAlertDeviceColumns } from "../testing/pre-chat-alert-device.js";
import { preNameSharingRsvpColumns } from "../testing/pre-name-sharing-rsvp.js";
import { seedPreActivityIdentities, seedPreActivityMembership, seedPreSetupUser } from "../testing/pre-activity-membership.js";
import Sqlite from "better-sqlite3";
import { and, eq, exists, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { expect, it } from "vitest";
import { z } from "zod";
import { comparableDisplayName, findActivePlatformAccount, placeholderEmail } from "#platform/api";
import type { Database } from "#platform/api";
import { community, communityActivity, passkey, user } from "#platform/api/schema";
import { openDatabase } from "../db/database.js";
import {
  chatFeedHead, chatMessage, communityPasswordReset, directConversation, meetupRsvp, pushDevice, pushJob, quickInvitePushEvent,
  session, virtueCrewIdentity, virtueCrewMeetup, virtueCrewMessage,
} from "../db/schema.js";
import { activePushSession } from "../notifications/push-devices.js";
import { timingSuppresses } from "../notifications/push-timing.js";
import { crewHistoryFixture } from "./chat-history-fixture.js";
import { importIdentities } from "./import-identities.js";
import { prepareMeetupHistory } from "./import-meetups.js";
import { fixtureInstant } from "./synthetic-fixtures.js";
import { meetupHistoryFixture } from "./synthetic-meetups.js";
import type { SyntheticMeetupHistory } from "./synthetic-meetups.js";

const existingAccount = "existing-email-free";
const existingMember = "existing-email-free-member";
const existingSession = "existing-current-session";
const expiresAt = new Date("2026-01-06T12:00:00.000Z");

function seedLegacyMeetups(db: Database, communityId: string, history: SyntheticMeetupHistory) {
  const members = new Map(db.select({ sourceId: virtueCrewIdentity.sourceId, id: virtueCrewIdentity.membershipId })
    .from(virtueCrewIdentity).where(and(eq(virtueCrewIdentity.communityId, communityId), eq(virtueCrewIdentity.sourceKind, "member")))
    .all().map(({ sourceId, id }) => [sourceId, id]));
  const { meetups, replies } = prepareMeetupHistory(history, new Set(members.keys()));
  for (const [sourceId, { source, details }] of meetups) {
    const organizerId = members.get(source.organizerId);
    if (!organizerId) throw new Error("Expected a legacy Meetup organizer");
    const meetupId = `legacy-meetup-${sourceId}`;
    const location = details.mode === "online" ? "" : [source.meetingSpot, source.meetingAddress].filter(Boolean).join(", ");
    db.run(sql`INSERT INTO meetup (id, community_id, organizer_id, create_operation_key, create_fingerprint,
      title, description, start_at, planning_zone, duration_minutes, mode, location, meeting_url, status, proposal_revision, created_at, updated_at)
      VALUES (${meetupId}, ${communityId}, ${organizerId}, ${`virtue-crew:${sourceId}`}, 'virtue-crew-import',
        ${source.title}, ${source.description ?? ""}, ${details.startAt.getTime()}, ${source.planningTimeZone}, ${source.durationMinutes},
        ${details.mode}, ${location}, '', ${details.status}, ${source.proposalVersion + 1}, ${details.createdAt.getTime()}, ${fixtureInstant.getTime()})`);
    db.run(sql`INSERT INTO virtue_crew_import_meetup (community_id, source_id, meetup_id) VALUES (${communityId}, ${sourceId}, ${meetupId})`);
  }
  for (const reply of replies) {
    const memberId = members.get(reply.memberId);
    const current = meetups.get(reply.meetupId);
    if (!memberId || !current) throw new Error("Expected a legacy Meetup reply reference");
    // Raw SQL, because this older database has no columns added since.
    db.run(sql`INSERT INTO meetup_rsvp (community_id, meetup_id, member_id, answer, proposal_revision, participation_mode, version)
      VALUES (${communityId}, ${`legacy-meetup-${reply.meetupId}`}, ${memberId}, ${reply.answer}, ${reply.proposalVersion + 1},
        ${reply.answer === "no" ? null : current.details.mode}, 1)`);
  }
}

function seedEligibility(db: Database & { $client: Sqlite.Database }, communityId: string, ownerId: string) {
  seedPreSetupUser(db, {
    id: existingAccount, name: "Email-free fixture", email: placeholderEmail(existingAccount), emailFree: true,
    createdAt: fixtureInstant, updatedAt: fixtureInstant,
  });
  seedPreActivityMembership(db, {
    id: existingMember, communityId, accountId: existingAccount, displayName: "Existing fixture member", role: "member", createdAt: fixtureInstant,
  });
  db.insert(passkey).values({
    id: "existing-passkey", userId: existingAccount, credentialID: "fixture-credential-id", publicKey: "fixture-public-key",
    counter: 0, deviceType: "singleDevice", backedUp: false,
  }).run();
  db.insert(session).values({
    id: existingSession, userId: existingAccount, token: "fixture-session-marker", expiresAt, createdAt: fixtureInstant, updatedAt: fixtureInstant,
  }).run();
  db.insert(communityPasswordReset).values({
    communityId, actorId: ownerId, subjectId: existingMember, actorVersion: 1, subjectVersion: 1, tokenHash: "fixture-reset-marker", expiresAt,
  }).run();
  db.$client.prepare(`INSERT INTO push_device (id, account_id, session_id, endpoint, p256dh, auth, time_zone,
    quiet_from, quiet_until, timing_revision, direct_messages, quick_invites)
    VALUES ('existing-device', ?, ?, 'https://push.example.test/fixture', 'fixture-key', 'fixture-auth', 'UTC',
      '11:00', '13:00', 3, 1, 1)`).run(existingAccount, existingSession);
  db.insert(pushJob).values({
    id: "existing-job", category: "direct-message", communityId, deviceId: "existing-device", actorId: ownerId,
    recipientId: existingMember, messageId: "existing-push-reference", expiresAt, availableAt: fixtureInstant,
  }).run();
}

function existingRows(db: Database, communityId: string) {
  return {
    account: findActivePlatformAccount(db, existingAccount),
    passkeys: db.select().from(passkey).all(),
    sessions: db.select().from(session).all(),
    devices: db.select(preChatAlertDeviceColumns).from(pushDevice).all(),
    eligibleDevices: db.select(preChatAlertDeviceColumns).from(pushDevice).where(exists(activePushSession(db, fixtureInstant))).all(),
    pushJobs: db.select().from(pushJob).all(),
    quickInviteEvents: db.select().from(quickInvitePushEvent).all(),
    recovery: db.select().from(communityPasswordReset).all(),
    activity: db.select().from(communityActivity).all(),
    meetups: db.select({ sourceId: virtueCrewMeetup.sourceId, meetupId: virtueCrewMeetup.meetupId })
      .from(virtueCrewMeetup).where(eq(virtueCrewMeetup.communityId, communityId)).all(),
    replies: db.select(preNameSharingRsvpColumns).from(meetupRsvp).where(eq(meetupRsvp.communityId, communityId)).all(),
  };
}

function triggers(sqlite: Sqlite.Database) {
  return sqlite.prepare("SELECT name, sql FROM sqlite_schema WHERE type = 'trigger' AND name <> 'meetup_welcome_blocked_pair' ORDER BY name").all();
}

it("preserves the provisional schema and rolls back both histories after a late combined write fails", () => {
  const directory = mkdtempSync(join(tmpdir(), "folkstead-chat-history-upgrade-"));
  const path = join(directory, "legacy.sqlite");
  const migrationsFolder = "apps/api/migrations";
  const journal = z.object({ entries: z.array(z.object({ tag: z.string() })) });
  const { entries } = journal.parse(JSON.parse(readFileSync(join(migrationsFolder, "meta/_journal.json"), "utf8")));
  const upgrade = entries.findIndex(({ tag }) => tag.endsWith("_virtue_crew_import_messages"));
  expect(upgrade).toBeGreaterThan(0);
  const source = crewHistoryFixture();
  try {
    const seed = () => {
      const prior = new Sqlite(path);
      try {
        prior.pragma("foreign_keys = ON");
        prior.function("activity_name", { deterministic: true }, (name: unknown) => typeof name === "string" ? comparableDisplayName(name) : null);
        prior.exec("CREATE TABLE __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)");
        const record = prior.prepare("INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)");
        prior.transaction(() => {
          for (const migration of readMigrationFiles({ migrationsFolder }).slice(0, upgrade)) {
            for (const statement of migration.sql) prior.exec(statement);
            record.run(migration.hash, migration.folderMillis);
          }
        })();
        const db = drizzle(prior);
        const { meetupHistory, ...identities } = meetupHistoryFixture("second");
        const communityId = seedPreActivityIdentities(db, identities);
        const owner = db.select().from(virtueCrewIdentity).where(eq(virtueCrewIdentity.sourceId, 1)).get();
        if (!owner) throw new Error("Expected existing owner mapping");
        seedLegacyMeetups(db, communityId, meetupHistory);
        db.insert(chatFeedHead).values({ communityId, feed: "community", messageHead: 1, changeHead: 2 }).run();
        // Seed the historical schema, which may have fewer columns than today's Chat table.
        prior.prepare(`
          INSERT INTO chat_message (id, author_id, community_id, feed, create_operation_key, create_fingerprint,
            sequence, version, body, created_at, updated_at)
          VALUES ('existing-message', ?, ?, 'community', 'existing-operation', 'existing-fingerprint',
            1, 2, 'Pre-upgrade fixture message', ?, ?)
        `).run(owner.membershipId, communityId, fixtureInstant.getTime(), fixtureInstant.getTime());
        seedEligibility(db, communityId, owner.membershipId);
        return { communityId, before: existingRows(db, communityId), beforeTriggers: triggers(prior) };
      } finally {
        prior.close();
      }
    };
    const { communityId, before, beforeTriggers } = seed();

    const upgraded = openDatabase(path);
    const fresh = openDatabase(":memory:");
    try {
      const db = upgraded.db;
      expect(before.account).toEqual({ id: existingAccount, email: null });
      expect(before.eligibleDevices).toHaveLength(1);
      const device = before.eligibleDevices[0];
      if (!device) throw new Error("Expected the pre-upgrade eligible device");
      expect(device).toMatchObject({ directMessages: true, quickInvites: true, timingRevision: 3 });
      expect(timingSuppresses(device, fixtureInstant)).toBe(true);
      expect(before.recovery).toHaveLength(1);
      expect(before.meetups).toHaveLength(3);
      expect(before.replies).toHaveLength(4);
      expect(beforeTriggers).toHaveLength(4);
      const upgradedTriggers = triggers(db.$client);
      expect(upgradedTriggers).toEqual(expect.arrayContaining(beforeTriggers));
      expect(triggers(fresh.db.$client)).toEqual(upgradedTriggers);
      expect(existingRows(db, communityId)).toEqual(before);
      expect(upgraded.db.select().from(chatFeedHead).all()).toMatchObject([{ messageHead: 1, changeHead: 2 }]);
      expect(upgraded.db.select().from(virtueCrewIdentity).all()).toHaveLength(4);
      expect(upgraded.db.select().from(virtueCrewMessage).all()).toEqual([]);
      const first = importIdentities(fresh.db, source, "dry-run");
      const second = importIdentities(db, source, "dry-run");
      expect(first.outcome).toBe("dry-run");
      expect(second).toEqual(first);
      expect(first.checkedDestination).toMatchObject({
        messageMappings: 10, meetupMappings: 3, meetupReplies: 4, meetupAttendanceNoticesDue: 0, pushJobs: 0, activityLogEntries: 0,
      });

      const freshPrior = importIdentities(fresh.db, meetupHistoryFixture("second"), "commit").communityId;
      const freshOwner = fresh.db.select().from(virtueCrewIdentity).where(eq(virtueCrewIdentity.sourceId, 1)).get();
      if (!freshPrior || !freshOwner) throw new Error("Expected the fresh database's prior Meetup history");
      seedEligibility(fresh.db, freshPrior, freshOwner.membershipId);
      const freshBefore = existingRows(fresh.db, freshPrior);
      expect(freshBefore.account).toEqual(before.account);
      expect(freshBefore.eligibleDevices).toEqual(before.eligibleDevices);
      for (const action of ["ABORT, 'private fixture detail'", "IGNORE"]) {
        db.$client.exec(`CREATE TEMP TRIGGER fail_combined_import BEFORE INSERT ON direct_mute
          WHEN EXISTS (SELECT 1 FROM virtue_crew_import_meetup WHERE community_id = NEW.community_id AND source_id = 24)
            AND EXISTS (SELECT 1 FROM direct_message WHERE community_id = NEW.community_id AND conversation_id = NEW.conversation_id)
          BEGIN SELECT RAISE(${action}); END`);
        try {
          const refused = importIdentities(db, source, "commit");
          expect(refused).toMatchObject({
            outcome: "refused",
            counts: { members: { mapped: 0 }, meetups: { source: 6, mapped: 0, omitted: 1, unresolved: 5 },
              meetupReplies: { source: 7, mapped: 0 }, directMessages: { source: 4, mapped: 0, unresolved: 4 } },
            destination: { communities: 0, meetupMappings: 0, messageMappings: 0, meetupReplies: 0, directMutes: 0 },
          });
          expect(refused.issues).toContainEqual({ reason: action === "IGNORE" ? "destination-mismatch" : "destination-write-failed" });
          expect(JSON.stringify(refused)).not.toContain("private fixture detail");
          if (action === "IGNORE") expect(refused.checkedDestination).toMatchObject({ meetupMappings: 3, messageMappings: 10, directMutes: 0 });
          expect(db.select().from(community).all()).toHaveLength(1);
          expect(db.select().from(user).all()).toHaveLength(5);
          expect(db.select().from(virtueCrewMeetup).all()).toHaveLength(3);
          expect(db.select().from(virtueCrewMessage).all()).toEqual([]);
          expect(db.select().from(directConversation).all()).toEqual([]);
          expect(existingRows(db, communityId)).toEqual(before);
        } finally {
          db.$client.exec("DROP TRIGGER fail_combined_import");
        }
      }
      const committed = importIdentities(db, source, "commit");
      expect(committed.outcome).toBe("committed");
      expect(committed.destination).toEqual(first.checkedDestination);
      const freshCommitted = importIdentities(fresh.db, source, "commit");
      expect(freshCommitted.outcome).toBe("committed");
      expect(freshCommitted.destination).toEqual(committed.destination);
      expect(existingRows(fresh.db, freshPrior)).toEqual(freshBefore);
      expect(fresh.db.$client.pragma("foreign_key_check")).toEqual([]);
      expect(upgraded.db.select().from(chatMessage).where(eq(chatMessage.id, "existing-message")).get())
        .toMatchObject({ body: "Pre-upgrade fixture message", sequence: 1, version: 2 });
      expect(upgraded.db.select().from(virtueCrewIdentity).all()).toHaveLength(8);
      expect(existingRows(db, communityId)).toEqual(before);
      expect(triggers(db.$client)).toEqual(upgradedTriggers);
      expect(upgraded.db.$client.pragma("foreign_key_check")).toEqual([]);
    } finally {
      fresh.close();
      upgraded.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
