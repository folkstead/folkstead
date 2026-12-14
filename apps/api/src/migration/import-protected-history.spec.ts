import { mkdtemp, readdir, rm, rmdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { and, eq, sql } from "drizzle-orm";
import sharp from "sharp";
import { expect, it, vi } from "vitest";
import { ChatFeedWakeups } from "#chat/api";
import { chatPageSchema } from "#contracts/chat";
import { profilePhotoSide } from "#contracts/profile-photo";
import { directMessagePageSchema } from "#direct-messages/contracts";
import { ProfilePhotoService } from "#members/api";
import { ChatArrivals } from "#messaging/api";
import { MembershipGuard } from "#platform/api";
import { openFeatureTestApp } from "#platform/api-testing";
import { community, memberPhoto, membership, user } from "#platform/api/schema";
import { openDatabase } from "../db/database.js";
import {
  chatPhoto, chatPushEvent, directBlock, meetupAttendanceSharing, notificationPreference, pushJob,
  virtueCrewIdentity, virtueCrewMeetup, virtueCrewMessage,
} from "../db/schema.js";
import { chatWithSharers } from "../testing/chat-with-sharers.js";
import { crewMediaFixture } from "./crew-media-fixture.js";
import { importProtectedHistory } from "./import-protected-history.js";
import { importSyntheticMedia } from "./import-synthetic-media.js";
import { protectedHistoryFixture } from "./protected-history-fixture.js";

function required<T>(value: T | undefined | null): T {
  if (value === undefined || value === null) throw new Error("Missing imported fixture row");
  return value;
}

it("serves imported attachments, scoped Meetup links and attendance through the current read rules", async () => {
  const directory = await mkdtemp(join(tmpdir(), "folkstead-import-read-"));
  try {
    const path = join(directory, "test.sqlite");
    const app = await openFeatureTestApp((db, auth) => chatWithSharers(db, auth, undefined, path));
    try {
      const wakeup = vi.spyOn(ChatFeedWakeups.prototype, "notify");
      const arrival = vi.spyOn(ChatArrivals.prototype, "publish");
      const { db } = app;
      const first = await crewMediaFixture();
      const second = await protectedHistoryFixture("second");
      const result = await importSyntheticMedia(db, path, first, "commit");
      const other = await importProtectedHistory(db, path, second.source, second.protection, "commit");
      expect(result).toMatchObject({ outcome: "committed", destination: {
        meetupLinks: 3, attendanceNotices: 2, redactedAttendanceNotices: 1, messagePhotos: 3,
        profilePhotos: 2, profileBlocks: 2, directConversations: 3, blockOnlyConversations: 1,
        meetupMappings: 3, meetupReplies: 5, communityMessages: 8, announcementMessages: 3, directMessages: 5,
        communityChatMutes: 2, announcementMutes: 2, directMutes: 1,
        pushJobs: 0, activityLogEntries: 0, messageChanges: 0, meetupAttendanceNoticesDue: 0,
      } });
      expect(wakeup).not.toHaveBeenCalled();
      expect(arrival).not.toHaveBeenCalled();
      expect(db.select().from(pushJob).all()).toEqual([]);
      expect(db.select().from(chatPushEvent).all()).toEqual([]);
      const id = required(result.communityId);
      const otherId = required(other.communityId);
      const flags = db.select({ sourceId: virtueCrewIdentity.sourceId, chat: notificationPreference.chatMuted,
        announcements: notificationPreference.announcementsMuted, all: notificationPreference.muted })
        .from(virtueCrewIdentity).leftJoin(notificationPreference, eq(notificationPreference.membershipId, virtueCrewIdentity.membershipId))
        .where(eq(virtueCrewIdentity.communityId, id)).orderBy(virtueCrewIdentity.sourceId).all();
      expect(flags).toEqual([
        { sourceId: 1, chat: null, announcements: null, all: null },
        { sourceId: 4, chat: true, announcements: false, all: false },
        { sourceId: 7, chat: false, announcements: true, all: false },
        { sourceId: 10, chat: true, announcements: true, all: false },
      ]);
      const mapping = (sourceId: number, scope = id) => required(db.select().from(virtueCrewMessage)
        .where(and(eq(virtueCrewMessage.communityId, scope), eq(virtueCrewMessage.sourceId, sourceId))).get());
      const meetupId = (sourceId: number, scope = id) => required(db.select().from(virtueCrewMeetup)
        .where(and(eq(virtueCrewMeetup.communityId, scope), eq(virtueCrewMeetup.sourceId, sourceId))).get()).meetupId;
      function identity(sourceId: number, scope = id) {
        const row = required(db.select({ id: user.id, email: user.email, memberId: membership.id })
          .from(virtueCrewIdentity).innerJoin(membership, eq(membership.id, virtueCrewIdentity.membershipId))
          .innerJoin(user, eq(user.id, membership.accountId))
          .where(and(eq(virtueCrewIdentity.communityId, scope), eq(virtueCrewIdentity.sourceId, sourceId))).get());
        return { ...row, cookie: app.signIn(row.email) };
      }
      const owner = identity(1);
      const member = identity(7);
      const privateMember = identity(10);
      const suspended = identity(4);
      const otherOwner = identity(1, otherId);
      const communityUrl = (scope: string) => `/api/communities/${scope}`;
      const feed = (name: string, scope = id) => `${communityUrl(scope)}/chat/${name}/messages`;
      const direct = (conversationId: string, scope = id) => `${communityUrl(scope)}/direct-messages/${conversationId}/messages`;
      const communityPhoto = `${feed("community")}/${mapping(2).messageId}/photo`;
      const announcementPhoto = `${feed("announcements")}/${mapping(8).messageId}/photo`;
      const conversationId = required(mapping(11).conversationId);
      const directPhoto = `${direct(conversationId)}/${mapping(11).messageId}/photo`;
      expect((await app.request(directPhoto, { cookie: member.cookie })).status).toBe(401);
      // Exercise the real resource guards once the test accounts have completed admission.
      for (const account of [owner, member, privateMember, suspended, otherOwner]) {
        db.update(user).set({ status: "active", emailFree: true }).where(eq(user.id, account.id)).run();
      }
      app.join(otherId, member.id, "Other profile");
      const profilePhotos = new ProfilePhotoService(db, { databasePath: path }, new MembershipGuard(db));
      const profileImage = await profilePhotos.read(member.id, id, owner.memberId);
      expect(await sharp(profileImage).metadata()).toMatchObject({ width: profilePhotoSide, height: profilePhotoSide });
      await expect(profilePhotos.read(otherOwner.id, id, owner.memberId)).rejects.toMatchObject({ status: 404 });
      await expect(profilePhotos.read(member.id, otherId, owner.memberId)).rejects.toMatchObject({ status: 404 });
      const blockOwner = db.select({ blocker: directBlock.blockerId }).from(directBlock)
        .where(and(eq(directBlock.communityId, id), eq(directBlock.conversationId, conversationId))).get();
      expect(blockOwner?.blocker).toBe(member.memberId);
      async function expectImage(url: string, cookie: string, width: number, height: number) {
        const response = await app.request(url, { cookie });
        expect(response.status).toBe(200);
        expect(response.headers.get("cache-control")).toContain("private");
        expect(response.headers.get("content-type")).toBe("image/webp");
        const metadata = await sharp(Buffer.from(await response.arrayBuffer())).metadata();
        expect(metadata).toMatchObject({ width, height });
        expect(metadata.exif).toBeUndefined();
      }
      await expectImage(communityPhoto, member.cookie, 1700, 37);
      await expectImage(announcementPhoto, member.cookie, 40, 23);
      await expectImage(directPhoto, member.cookie, 17, 25);
      await expectImage(directPhoto, privateMember.cookie, 17, 25);
      for (const [url, cookie] of [
        [communityPhoto, suspended.cookie], [communityPhoto, otherOwner.cookie], [announcementPhoto, otherOwner.cookie],
        [directPhoto, owner.cookie], [directPhoto, otherOwner.cookie],
        [`${direct(conversationId, otherId)}/${mapping(11).messageId}/photo`, member.cookie],
        [`${direct(required(mapping(30).conversationId))}/${mapping(11).messageId}/photo`, privateMember.cookie],
        [`${feed("announcements")}/${mapping(2).messageId}/photo`, member.cookie],
        [`${feed("community")}/${mapping(53).messageId}/photo`, member.cookie],
      ] as const) {
        expect((await app.request(url, { cookie })).status).toBe(404);
      }

      const shared = chatPageSchema.parse(await (await app.request(feed("community"), { cookie: member.cookie })).json());
      expect(shared.items.find(({ id }) => id === mapping(15).messageId)).toMatchObject({ meetup: { available: true, id: meetupId(21) } });
      expect(shared.items.find(({ id }) => id === mapping(18).messageId)).toMatchObject({ meetup: null, body: "Meetup unavailable" });
      expect(shared.items.find(({ id }) => id === mapping(19).messageId)).toMatchObject({
        sequence: 4, author: null, notice: { kind: "meetup-attendance", attendanceShared: false, meetup: { id: meetupId(24) } },
      });
      expect(shared.items.find(({ id }) => id === mapping(20).messageId)).toMatchObject({
        sequence: 5, author: { id: member.memberId }, notice: { kind: "meetup-attendance", attendanceShared: true, meetup: { id: meetupId(21) } },
      });
      expect(shared.readSequence).toBe(0);
      const privacy = db.select().from(meetupAttendanceSharing).where(eq(meetupAttendanceSharing.communityId, id)).all();
      expect(privacy).toEqual([{ communityId: id, memberId: privateMember.memberId, shown: false }]);
      const announcements = chatPageSchema.parse(await (await app.request(feed("announcements"), { cookie: member.cookie })).json());
      expect(announcements.items.find(({ id }) => id === mapping(16).messageId)?.body)
        .toBe(`Synthetic announcement caption\n\n[View Meetup](/c/${first.source.slug}/meetups/${meetupId(24)})`);
      const pair = directMessagePageSchema.parse(await (await app.request(direct(conversationId), { cookie: member.cookie })).json());
      expect(pair.items.find(({ id }) => id === mapping(17).messageId)?.body)
        .toBe(`[View Meetup](/c/${first.source.slug}/meetups/${meetupId(27)})`);
      expect(meetupId(27)).not.toBe(meetupId(27, otherId));
      const crossCommunity = await app.request(`${communityUrl(otherId)}/meetups/${meetupId(27)}`, { cookie: member.cookie });
      expect(crossCommunity.status).toBe(404);

      db.update(community).set({ featureSwitches: JSON.stringify({ "direct-message-photos": "off", "attendee-names": "off" }) })
        .where(eq(community.id, id)).run();
      expect((await app.request(directPhoto, { cookie: member.cookie })).status).toBe(404);
      const hidden = chatPageSchema.parse(await (await app.request(feed("community"), { cookie: member.cookie })).json());
      expect(hidden.items.find(({ id }) => id === mapping(20).messageId)).toMatchObject({ author: null, notice: { attendanceShared: false } });
    } finally {
      vi.restoreAllMocks();
      await app.close();
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

it("discards staged files on dry run, late database rollback, count mismatch and replay", async () => {
  const directory = await mkdtemp(join(tmpdir(), "folkstead-import-rollback-"));
  const path = join(directory, "test.sqlite");
  const storage = openDatabase(path);
  try {
    const { db } = storage;
    const fixture = await crewMediaFixture();
    const importFixture = (mode: "commit" | "dry-run") => importSyntheticMedia(db, path, fixture, mode);
    const scopes = async () => Promise.all(["chat-photos", "profile-photos"].map((folder) => readdir(join(directory, folder))));
    const expectRolledBack = () => {
      expect(db.select().from(virtueCrewMessage).all()).toEqual([]);
      expect(db.select().from(virtueCrewMeetup).all()).toEqual([]);
      expect(db.select().from(chatPhoto).all()).toEqual([]);
      expect(db.select().from(memberPhoto).all()).toEqual([]);
      expect(db.select().from(notificationPreference).all()).toEqual([]);
      expect(db.select().from(community).all()).toEqual([]);
    };
    const dry = await importFixture("dry-run");
    expect(dry).toMatchObject({ outcome: "dry-run", checkedDestination: { messagePhotos: 3, profilePhotos: 2, meetupLinks: 3 },
      destination: { messagePhotos: 0, profilePhotos: 0 } });
    expect(await scopes()).toEqual([[], []]);
    expectRolledBack();
    for (const [failure, reason] of [
      [sql`CREATE TEMP TRIGGER fail_media AFTER INSERT ON member_photo WHEN EXISTS (
        SELECT 1 FROM chat_photo WHERE community_id = NEW.community_id
      ) BEGIN SELECT RAISE(ABORT, 'synthetic private detail'); END`, "destination-write-failed"],
      [sql`CREATE TEMP TRIGGER fail_media BEFORE INSERT ON chat_message_meetup BEGIN SELECT RAISE(IGNORE); END`, "destination-mismatch"],
    ] as const) {
      db.run(failure);
      const report = await importFixture("commit");
      expect(report.outcome).toBe("refused");
      expect(report.issues).toContainEqual({ reason });
      expect(JSON.stringify(report)).not.toContain("synthetic private detail");
      expect(await scopes()).toEqual([[], []]);
      expectRolledBack();
      db.run(sql`DROP TRIGGER fail_media`);
    }
    const profileRoot = join(directory, "profile-photos");
    await rmdir(profileRoot);
    await writeFile(profileRoot, "synthetic file blocking profile staging", { flag: "wx" });
    const stageFailure = await importFixture("commit");
    expect(stageFailure.outcome).toBe("refused");
    expect(stageFailure.issues).toContainEqual({ reason: "profile-photo-stage-failed" });
    expect(await readdir(join(directory, "chat-photos"))).toEqual([]);
    expectRolledBack();
    await rm(profileRoot);

    const committed = await importFixture("commit");
    expect(committed.destination).toEqual(dry.checkedDestination);
    expect(committed.counts).toEqual(dry.counts);
    const committedId = required(committed.communityId);
    const files = await Promise.all(["chat-photos", "profile-photos"].map((folder) => readdir(join(directory, folder, committedId))));
    expect(files.map((entries) => entries.length)).toEqual([3, 2]);
    const replay = await importFixture("commit");
    expect(replay).toMatchObject({ outcome: "refused" });
    expect(replay.issues).toContainEqual({ reason: "target-slug-exists" });
    expect(await scopes()).toEqual([[committedId], [committedId]]);
    const redacted = JSON.stringify(committed);
    for (const privateValue of [directory, fixture.source.slug, "Synthetic announcement caption", "Synthetic member 10"]) {
      expect(redacted).not.toContain(privateValue);
    }
  } finally {
    storage.close();
    await rm(directory, { recursive: true, force: true });
  }
});

it("refuses corrupt binary input before making destination rows or files", async () => {
  const directory = await mkdtemp(join(tmpdir(), "folkstead-invalid-import-"));
  const path = join(directory, "test.sqlite");
  const storage = openDatabase(path);
  try {
    const { source, protection } = await protectedHistoryFixture();
    const bytes = Buffer.from("invalid synthetic photo");
    const bad = { ...protection, photos: protection.photos.map((photo) => photo.messageId === 8 ? { ...photo, bytes } : photo) };
    const report = await importProtectedHistory(storage.db, path, source, bad, "commit");
    expect(report.outcome).toBe("refused");
    expect(report.issues).toContainEqual({ reason: "invalid-message-photo", source: { kind: "messagePhotos", id: 8 } });
    expect(report.counts.messagePhotos).toEqual({ source: 4, mapped: 0, omitted: 1, unresolved: 3 });
    expect(JSON.stringify(report)).not.toContain(bytes.toString());
    expect(await readdir(directory)).not.toContain("chat-photos");
    expect(storage.db.select().from(community).all()).toEqual([]);
  } finally {
    storage.close();
    await rm(directory, { recursive: true, force: true });
  }
});
