import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Sqlite from "better-sqlite3";
import { and, eq, getTableColumns } from "drizzle-orm";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { readMigrationFiles } from "drizzle-orm/migrator";
import sharp from "sharp";
import { expect, it, vi } from "vitest";
import { z } from "zod";
import { blockedMemberIds } from "#direct-messages/api";
import { profilePhotoSide } from "#contracts/profile-photo";
import { ProfilePhotoService } from "#members/api";
import { CommunityPhotoFiles, comparableDisplayName, MembershipGuard } from "#platform/api";
import type { Database } from "#platform/api";
import { community, communityActivity, memberPhoto, membership, user } from "#platform/api/schema";
import { celebrationCandidates } from "#profile-dates/api";
import { openDatabase } from "../db/database.js";
import { seedPreActivityIdentities } from "../testing/pre-activity-membership.js";
import {
  account, chatCelebration, chatPushEvent, directBlock, directConversation, directMessage, meetupPushEvent, notificationPreference, profileCelebrationConsent,
  profileCelebrationSettings, profileDateCelebration, profileDateEntry, profileDateField, profileDateGrant, profileDateSection, profileDateSettings,
  profileFieldChoice, profileFieldOption, pushJob, session, virtueCrewIdentity, virtueCrewMeetup, virtueCrewMessage,
} from "../db/schema.js";
import { importProfiles } from "./import-profiles.js";
import { fixtureInstant, identityFixture } from "./synthetic-fixtures.js";
import { profileHistoryFixture } from "./synthetic-profiles.js";

function scopedMember(db: Database, communityId: string, sourceId: number) {
  const row = db.select({ id: membership.id, accountId: membership.accountId }).from(virtueCrewIdentity)
    .innerJoin(membership, and(eq(membership.communityId, virtueCrewIdentity.communityId), eq(membership.id, virtueCrewIdentity.membershipId)))
    .where(and(eq(virtueCrewIdentity.communityId, communityId), eq(virtueCrewIdentity.sourceId, sourceId))).get();
  if (!row || row.accountId === null) throw new Error("Missing fixture membership account");
  return { id: row.id, accountId: row.accountId };
}

function storedProfiles(db: Database, communityId: string) {
  return db.select({ member: profileDateEntry.membershipId, type: profileDateField.type, value: profileDateEntry.value, shared: profileDateEntry.shared })
    .from(profileDateEntry).innerJoin(profileDateField, and(eq(profileDateEntry.communityId, profileDateField.communityId),
      eq(profileDateEntry.fieldId, profileDateField.id))).where(eq(profileDateEntry.communityId, communityId)).all();
}

const photos = (db: Database, communityId: string) => db.select().from(memberPhoto).where(eq(memberPhoto.communityId, communityId)).all();

function activateForReadTest(db: Database, accountId: string, email: string) {
  db.update(user).set({ status: "active", email, emailVerified: true }).where(eq(user.id, accountId)).run();
}

async function seedBeforeUpgrade(path: string, jpeg: Buffer) {
  const migrationsFolder = "apps/api/migrations";
  const journal = z.object({ entries: z.array(z.object({ tag: z.string() })) });
  const { entries } = journal.parse(JSON.parse(await readFile(join(migrationsFolder, "meta/_journal.json"), "utf8")));
  const upgrade = entries.findIndex(({ tag }) => tag.endsWith("_chat_notification_categories"));
  expect(upgrade).toBeGreaterThan(0);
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
    const communityId = seedPreActivityIdentities(db, identityFixture("second"));
    const owner = scopedMember(db, communityId, 1);
    const recipient = scopedMember(db, communityId, 7);
    activateForReadTest(db, owner.accountId, "native-owner@example.test");
    activateForReadTest(db, recipient.accountId, "native-recipient@example.test");
    const fieldId = randomUUID();
    const sectionId = randomUUID();
    db.insert(profileDateSettings).values({ communityId, revision: 3 }).run();
    db.insert(profileDateSection).values({ id: sectionId, communityId, name: "Prior profile", position: 0 }).run();
    // The old schema has no default key column, which a Drizzle insert would name.
    prior.prepare(`INSERT INTO profile_date_field (id, community_id, section_id, name, help_text, type, format, sharing, position, archived)
      VALUES (?, ?, ?, 'Prior phone', '', 'phone', 'none', 'selected-or-community', 0, 0)`).run(fieldId, communityId, sectionId);
    db.insert(profileDateEntry).values({
      communityId, membershipId: owner.id, fieldId, value: "+14155550199", shared: false, version: 2,
    }).run();
    db.insert(profileDateGrant).values({ communityId, membershipId: owner.id, fieldId, recipientId: recipient.id }).run();
    db.insert(account).values({
      id: "prior-credential", accountId: owner.accountId, userId: owner.accountId, providerId: "credential",
      password: "synthetic-hash-marker", createdAt: fixtureInstant, updatedAt: fixtureInstant,
    }).run();
    db.insert(session).values({
      id: "prior-session", userId: owner.accountId, token: "synthetic-session-marker",
      expiresAt: new Date("2026-01-10T00:00:00Z"), createdAt: fixtureInstant, updatedAt: fixtureInstant,
    }).run();
    // The old schema has the general preference, and the feed flags arrive in the upgrade.
    prior.prepare("INSERT INTO notification_preference (membership_id, detail, muted) VALUES (?, 'private', 1)").run(owner.id);
    // Place the historical photo directly so fixture setup uses only the tables available before the upgrade.
    const files = new CommunityPhotoFiles(path, "profile-photos", () => new Error("Missing fixture photo"));
    const storageKey = await files.store(communityId, await sharp(jpeg).resize(profilePhotoSide, profilePhotoSide).webp().toBuffer());
    db.insert(memberPhoto).values({
      communityId, membershipId: owner.id, storageKey, operationKey: "prior-photo", fingerprint: "fixture-photo", updatedAt: fixtureInstant,
    }).run();
    return { communityId, owner, before: priorRows(db, communityId) };
  } finally {
    prior.close();
  }
}

/** Every column the old schema already had. */
function columnsBeforeUpgrade() {
  const { id, communityId, sectionId, name, helpText, type, format, archived, required, sharing, position } = getTableColumns(profileDateField);
  return { id, communityId, sectionId, name, helpText, type, format, archived, required, sharing, position };
}

function priorRows(db: Database, communityId: string) {
  return {
    fields: db.select(columnsBeforeUpgrade()).from(profileDateField).where(eq(profileDateField.communityId, communityId)).all(),
    values: storedProfiles(db, communityId),
    grants: db.select().from(profileDateGrant).where(eq(profileDateGrant.communityId, communityId)).all(),
    photos: photos(db, communityId),
    credentials: db.select().from(account).all(),
    sessions: db.select().from(session).all(),
    preferences: db.select({ membershipId: notificationPreference.membershipId, detail: notificationPreference.detail, muted: notificationPreference.muted })
      .from(notificationPreference).innerJoin(membership, eq(notificationPreference.membershipId, membership.id))
      .where(eq(membership.communityId, communityId)).all(),
  };
}

it("imports a scoped profile over a seeded database upgrade and serves only authorized photos", async () => {
  const directory = await mkdtemp(join(tmpdir(), "folkstead-profile-upgrade-"));
  try {
    const path = join(directory, "fixture.sqlite");
    const { source, profiles } = await profileHistoryFixture();
    const image = profiles.photos[0];
    if (!image) throw new Error("Missing generated fixture photo");
    const prior = await seedBeforeUpgrade(path, image.jpeg);
    const storage = openDatabase(path);
    try {
      const { db } = storage;
      expect(priorRows(db, prior.communityId)).toEqual(prior.before);
      const root = join(directory, "profile-photos");
      const dryRun = await importProfiles(db, path, source, profiles, "dry-run");
      expect(dryRun.outcome).toBe("dry-run");
      const fresh = openDatabase(":memory:");
      try {
        expect(await importProfiles(fresh.db, join(directory, "fresh", "fixture.sqlite"), source, profiles, "dry-run")).toEqual(dryRun);
      } finally {
        fresh.close();
      }
      expect(await readdir(root)).toEqual([prior.communityId]);
      const report = await importProfiles(db, path, source, profiles, "commit");
      expect(report.outcome).toBe("committed");
      expect(report.destination).toEqual(dryRun.checkedDestination);
      const { communityId } = report;
      if (!communityId) throw new Error("Missing imported community");
      const owner = scopedMember(db, communityId, 1);
      const suspended = scopedMember(db, communityId, 4);
      const blocker = scopedMember(db, communityId, 7);
      const peer = scopedMember(db, communityId, 10);
      expect(owner.id).not.toBe(prior.owner.id);
      expect(priorRows(db, prior.communityId)).toEqual(prior.before);
      const preferences = db.select().from(notificationPreference).all();
      expect(preferences).toHaveLength(4);
      expect(preferences).toEqual(expect.arrayContaining([
        { membershipId: prior.owner.id, detail: "private", muted: true, chatMuted: false, announcementsMuted: false },
        { membershipId: suspended.id, detail: "full", muted: false, chatMuted: true, announcementsMuted: false },
        { membershipId: blocker.id, detail: "full", muted: false, chatMuted: false, announcementsMuted: true },
        { membershipId: peer.id, detail: "full", muted: false, chatMuted: true, announcementsMuted: true },
      ]));
      expect(storedProfiles(db, communityId)).toEqual(expect.arrayContaining([
        { member: owner.id, type: "text", value: "Synthetic bio\nSecond line.", shared: true },
        { member: owner.id, type: "choice", value: null, shared: false },
        { member: owner.id, type: "phone", value: "+14155550101", shared: true },
        { member: owner.id, type: "email", value: "Fixture@example.test", shared: false },
        { member: owner.id, type: "date", value: "2020-02-29", shared: true },
        { member: blocker.id, type: "email", value: "blocked@example.test", shared: true },
        { member: blocker.id, type: "date", value: "2021-02-28", shared: false },
        { member: peer.id, type: "phone", value: "+14155550110", shared: false },
      ]));
      const areas = db.select({ label: profileFieldOption.label, member: profileFieldChoice.membershipId }).from(profileFieldChoice)
        .innerJoin(profileFieldOption, and(eq(profileFieldChoice.communityId, profileFieldOption.communityId),
          eq(profileFieldChoice.fieldId, profileFieldOption.fieldId), eq(profileFieldChoice.optionId, profileFieldOption.id)))
        .where(eq(profileFieldChoice.communityId, communityId)).all();
      expect(areas).toEqual(expect.arrayContaining([{ member: owner.id, label: "Northwest" }, { member: owner.id, label: "Virtual" }]));
      expect(areas).toHaveLength(2);
      const consent = db.select().from(profileCelebrationConsent).where(eq(profileCelebrationConsent.communityId, communityId)).all();
      expect(consent).toEqual([{
        communityId, membershipId: blocker.id, consentedAt: fixtureInstant,
        fieldId: db.select().from(profileCelebrationSettings).where(eq(profileCelebrationSettings.communityId, communityId)).get()?.fieldId,
      }]);
      expect(celebrationCandidates(db)).toEqual([]);

      const grants = () => db.select({ owner: profileDateGrant.membershipId, recipient: profileDateGrant.recipientId })
        .from(profileDateGrant).where(eq(profileDateGrant.communityId, communityId)).all();
      expect(grants()).toEqual([{ owner: blocker.id, recipient: owner.id }]);
      expect(report.issues).toEqual(expect.arrayContaining([
        { reason: "blocked-contact-grant", source: { kind: "contactGrants", id: 7, memberId: 10, field: "phone" } },
        { reason: "blocked-contact-grant", source: { kind: "contactGrants", id: 10, memberId: 7, field: "phone" } },
      ]));
      expect(blockedMemberIds(db, communityId, blocker.id)).toEqual(new Set([peer.id, suspended.id]));
      expect(blockedMemberIds(db, communityId, peer.id)).toEqual(new Set([blocker.id]));
      const existingThread = db.select().from(directBlock).innerJoin(directConversation, and(
        eq(directBlock.communityId, directConversation.communityId), eq(directBlock.conversationId, directConversation.id),
      )).where(eq(directBlock.communityId, communityId)).all().find(({ direct_conversation: conversation }) => conversation.messageHead > 0);
      if (!existingThread) throw new Error("Missing the imported block on Chat history");
      expect(existingThread.direct_block.blockerId).toBe(blocker.id);
      expect(db.select().from(directMessage).where(eq(directMessage.conversationId, existingThread.direct_conversation.id)).all()).toHaveLength(3);
      db.delete(directBlock).where(eq(directBlock.conversationId, existingThread.direct_conversation.id)).run();
      expect(grants()).toEqual([{ owner: blocker.id, recipient: owner.id }]);

      const service = new ProfilePhotoService(db, { databasePath: path }, new MembershipGuard(db));
      const notFound = { status: 404 };
      await expect(service.read(owner.accountId, communityId, owner.id)).rejects.toMatchObject(notFound);
      activateForReadTest(db, owner.accountId, "fixture-photo-owner@example.test");
      activateForReadTest(db, blocker.accountId, "fixture-photo-viewer@example.test");
      activateForReadTest(db, suspended.accountId, "fixture-photo-suspended@example.test");
      const bytes = await service.read(blocker.accountId, communityId, owner.id);
      const metadata = await sharp(bytes).metadata();
      expect(metadata).toMatchObject({ format: "webp", width: 320, height: 320 });
      expect(metadata.exif).toBeUndefined();
      expect(photos(db, communityId).map(({ membershipId }) => membershipId).sort()).toEqual([owner.id, suspended.id].sort());
      await expect(service.read(blocker.accountId, communityId, suspended.id)).rejects.toMatchObject(notFound);
      await expect(service.read(prior.owner.accountId, communityId, owner.id)).rejects.toMatchObject(notFound);
      await expect(service.read(prior.owner.accountId, prior.communityId, owner.id)).rejects.toMatchObject(notFound);
      await expect(service.read(blocker.accountId, prior.communityId, prior.owner.id)).rejects.toMatchObject(notFound);

      expect((await importProfiles(db, path, source, profiles, "commit")).issues).toContainEqual({ reason: "target-slug-exists" });
      expect(new Set(await readdir(root))).toEqual(new Set([prior.communityId, communityId]));
      expect(db.$client.pragma("foreign_key_check")).toEqual([]);
      for (const table of [chatCelebration, profileDateCelebration, pushJob, chatPushEvent, meetupPushEvent, communityActivity]) {
        expect(db.select().from(table).all()).toEqual([]);
      }
      expect(priorRows(db, prior.communityId)).toEqual(prior.before);
    } finally {
      storage.close();
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

it("validates every source photo and fails closed on ambiguous blocks before opening the import transaction", async () => {
  const directory = await mkdtemp(join(tmpdir(), "folkstead-profile-invalid-"));
  const storage = openDatabase(":memory:");
  try {
    const { source, profiles } = await profileHistoryFixture();
    const transaction = vi.spyOn(storage.db, "transaction");
    const path = join(directory, "fixture.sqlite");
    const jpeg = await sharp({ create: { width: 80, height: 80, channels: 3, background: "#663355" } }).jpeg().toBuffer();
    const report = await importProfiles(storage.db, path, source, {
      ...profiles, photos: [...profiles.photos, { memberId: 7, jpeg }],
      blocks: [...profiles.blocks, { ownerId: 10, memberId: 999 }],
    }, "commit");
    expect(report.outcome).toBe("refused");
    expect(report.issues).toContainEqual({ reason: "invalid-profile-photo", source: { kind: "profilePhotos", id: 7 } });
    expect(report.issues).toContainEqual({ reason: "invalid-profile-block", source: { kind: "profileBlocks", id: 10, memberId: 999 } });
    expect(transaction).not.toHaveBeenCalled();
    expect(await readdir(directory)).toEqual([]);
  } finally {
    storage.close();
    await rm(directory, { recursive: true, force: true });
  }
});

it("removes staged photo files and rolls back the whole combined import after a late row failure", async () => {
  const directory = await mkdtemp(join(tmpdir(), "folkstead-profile-rollback-"));
  const storage = openDatabase(":memory:");
  try {
    const { db } = storage;
    const { source, profiles } = await profileHistoryFixture();
    db.$client.exec(`CREATE TEMP TRIGGER fail_second_photo BEFORE INSERT ON member_photo
      WHEN EXISTS (SELECT 1 FROM member_photo WHERE community_id = NEW.community_id)
        AND EXISTS (SELECT 1 FROM virtue_crew_import_meetup WHERE community_id = NEW.community_id)
        AND EXISTS (SELECT 1 FROM virtue_crew_import_message WHERE community_id = NEW.community_id)
        AND EXISTS (SELECT 1 FROM notification_preference p JOIN membership m ON m.id = p.membership_id WHERE m.community_id = NEW.community_id)
      BEGIN SELECT RAISE(ABORT, 'private fixture error'); END`);
    const report = await importProfiles(db, join(directory, "fixture.sqlite"), source, profiles, "commit");
    expect(report.outcome).toBe("refused");
    expect(report.issues).toContainEqual({ reason: "destination-write-failed" });
    expect(JSON.stringify(report)).not.toContain("private fixture error");
    for (const table of [community, user, virtueCrewIdentity, virtueCrewMeetup, virtueCrewMessage, profileDateEntry, directBlock,
      memberPhoto, notificationPreference, pushJob, chatPushEvent, meetupPushEvent]) {
      expect(db.select().from(table).all()).toEqual([]);
    }
    expect(await readdir(join(directory, "profile-photos"))).toEqual([]);
  } finally {
    storage.close();
    await rm(directory, { recursive: true, force: true });
  }
});
