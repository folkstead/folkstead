import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ChatFeedWakeups } from "#chat/api";
import { ChatArrivals } from "#messaging/api";
import { community, membership, passkey, user } from "#platform/api/schema";
import { openDatabase } from "../db/database.js";
import {
  account, chatPushEvent, directMute, notificationPreference, pushDevice, pushJob, session,
  virtueCrewIdentity, virtueCrewMeetup, virtueCrewMessage,
} from "../db/schema.js";
import { chatHistoryFixture, crewHistoryFixture } from "./chat-history-fixture.js";
import { importIdentities } from "./import-identities.js";
import { fixtureInstant } from "./synthetic-fixtures.js";

let storage: ReturnType<typeof openDatabase>;
beforeEach(() => { storage = openDatabase(":memory:"); });
afterEach(() => {
  vi.restoreAllMocks();
  storage.close();
});

const destinationCounts = { communityChatMutes: 2, announcementMutes: 2, directMutes: 1 };
const mapped = { source: 2, mapped: 2, omitted: 0, unresolved: 0 };
const unresolved = { source: 2, mapped: 0, omitted: 0, unresolved: 2 };

function importedId(report: ReturnType<typeof importIdentities>) {
  expect(report.outcome).toBe("committed");
  if (!report.communityId) throw new Error("Expected an imported community");
  return report.communityId;
}

function preferences(communityId: string) {
  const saved = notificationPreference;
  const identity = virtueCrewIdentity;
  return storage.db.select({ sourceId: identity.sourceId, detail: saved.detail, muted: saved.muted,
    chatMuted: saved.chatMuted, announcementsMuted: saved.announcementsMuted })
    .from(identity).leftJoin(saved, eq(saved.membershipId, identity.membershipId))
    .where(eq(identity.communityId, communityId)).orderBy(identity.sourceId).all();
}

function expectEmptyDestination() {
  const db = storage.db;
  expect(db.select().from(community).all()).toEqual([]);
  expect(db.select().from(membership).all()).toEqual([]);
  expect(db.select().from(user).all()).toEqual([]);
  expect(db.select().from(notificationPreference).all()).toEqual([]);
  expect(db.select().from(virtueCrewIdentity).all()).toEqual([]);
  expect(db.select().from(virtueCrewMessage).all()).toEqual([]);
  expect(db.select().from(virtueCrewMeetup).all()).toEqual([]);
  expect(db.select().from(directMute).all()).toEqual([]);
}

it("preserves all four feed settings and keeps direct mutes, other communities and other memberships independent", () => {
  const db = storage.db;
  const wake = vi.spyOn(ChatFeedWakeups.prototype, "notify");
  const arrival = vi.spyOn(ChatArrivals.prototype, "publish");
  const first = chatHistoryFixture();
  const secondSource = chatHistoryFixture("second");
  const second = { ...secondSource, chatHistory: { ...secondSource.chatHistory,
    sharedFeedMutes: { community: [7], announcements: [] } } };
  const secondId = importedId(importIdentities(db, second, "commit"));
  const report = importIdentities(db, first, "commit");
  const firstId = importedId(report);
  expect(report).toMatchObject({ issues: [], counts: { communityChatMutes: mapped, announcementMutes: mapped },
    checkedDestination: destinationCounts, destination: destinationCounts });
  const firstPreferences = [
    { sourceId: 1, detail: null, muted: null, chatMuted: null, announcementsMuted: null },
    { sourceId: 4, detail: "full", muted: false, chatMuted: true, announcementsMuted: false },
    { sourceId: 7, detail: "full", muted: false, chatMuted: false, announcementsMuted: true },
    { sourceId: 10, detail: "full", muted: false, chatMuted: true, announcementsMuted: true },
  ];
  expect(preferences(firstId)).toEqual(firstPreferences);
  const secondPreferences = [
    { sourceId: 1, detail: null, muted: null, chatMuted: null, announcementsMuted: null },
    { sourceId: 4, detail: null, muted: null, chatMuted: null, announcementsMuted: null },
    { sourceId: 7, detail: "full", muted: false, chatMuted: true, announcementsMuted: false },
    { sourceId: 10, detail: null, muted: null, chatMuted: null, announcementsMuted: null },
  ];
  expect(preferences(secondId)).toEqual(secondPreferences);
  const directs = db.select({ communityId: directMute.communityId, sourceId: virtueCrewIdentity.sourceId }).from(directMute)
    .innerJoin(virtueCrewIdentity, eq(virtueCrewIdentity.membershipId, directMute.memberId)).all();
  expect(directs).toHaveLength(2);
  expect(directs).toContainEqual({ communityId: firstId, sourceId: 7 });
  expect(directs).toContainEqual({ communityId: secondId, sourceId: 7 });

  const imported = db.select({ accountId: membership.accountId }).from(virtueCrewIdentity)
    .innerJoin(membership, eq(membership.id, virtueCrewIdentity.membershipId))
    .where(and(eq(virtueCrewIdentity.communityId, firstId), eq(virtueCrewIdentity.sourceId, 10))).get();
  if (!imported) throw new Error("Expected an imported membership");
  db.insert(membership).values({ id: "other-membership", communityId: secondId, accountId: imported.accountId,
    displayName: "Another synthetic profile", role: "member", createdAt: fixtureInstant }).run();
  const other = { membershipId: "other-membership", detail: "private", muted: true, chatMuted: false, announcementsMuted: false } as const;
  db.insert(notificationPreference).values(other).run();

  const replay = importIdentities(db, first, "commit");
  expect(replay).toMatchObject({ outcome: "refused",
    counts: { communityChatMutes: unresolved, announcementMutes: unresolved } });
  expect(replay.issues).toContainEqual({ reason: "target-slug-exists" });
  expect(preferences(firstId)).toEqual(firstPreferences);
  expect(preferences(secondId)).toEqual(secondPreferences);
  expect(db.select().from(notificationPreference).where(eq(notificationPreference.membershipId, other.membershipId)).get()).toEqual(other);
  expect(wake).not.toHaveBeenCalled();
  expect(arrival).not.toHaveBeenCalled();
  for (const table of [account, passkey, session, pushDevice, pushJob, chatPushEvent]) expect(db.select().from(table).all()).toEqual([]);
  const serialized = JSON.stringify(report);
  for (const value of [first.slug, imported.accountId, ...first.members.map(({ username }) => username)]) {
    expect(serialized).not.toContain(value);
  }
  for (const { membershipId } of db.select().from(notificationPreference).all()) expect(serialized).not.toContain(membershipId);
});

it.each([
  { community: [4, 4], announcements: [4], reason: "duplicate-feed-mute" },
  { community: [4], announcements: [7, 7], reason: "duplicate-feed-mute" },
  { community: [99], announcements: [7], reason: "invalid-feed-mute" },
])("refuses $reason with a redacted issue before importing any history", ({ community, announcements, reason }) => {
  const fixture = chatHistoryFixture();
  const source = { ...fixture, chatHistory: { ...fixture.chatHistory, sharedFeedMutes: { community, announcements } } };
  expect(importIdentities(storage.db, source, "commit")).toMatchObject({
    outcome: "refused", issues: [{ reason }],
    counts: { communityChatMutes: { mapped: 0, unresolved: community.length }, announcementMutes: { mapped: 0, unresolved: announcements.length } },
  });
  expectEmptyDestination();
});

it("checks a dry run and rolls back identities, both histories and preferences after a write or reconciliation failure", () => {
  const db = storage.db;
  const source = crewHistoryFixture();
  const dry = importIdentities(db, source, "dry-run");
  expect(dry).toMatchObject({ outcome: "dry-run", counts: { communityChatMutes: mapped, announcementMutes: mapped },
    checkedDestination: { ...destinationCounts, meetupMappings: 3 },
    destination: { communityChatMutes: 0, announcementMutes: 0, directMutes: 0, meetupMappings: 0 } });
  expectEmptyDestination();

  const cases = [
    { trigger: `BEFORE INSERT ON notification_preference BEGIN SELECT RAISE(ABORT, 'private synthetic detail'); END`, reason: "destination-write-failed" },
    { trigger: "BEFORE INSERT ON notification_preference BEGIN SELECT RAISE(IGNORE); END", reason: "destination-mismatch" },
    // The same total for each feed is insufficient when memberships have the wrong flags.
    { trigger: `AFTER INSERT ON notification_preference BEGIN
      UPDATE notification_preference SET chat_muted = NEW.announcements_muted, announcements_muted = NEW.chat_muted
      WHERE membership_id = NEW.membership_id; END`, reason: "destination-mismatch" },
    { trigger: `AFTER INSERT ON chat_feed_head WHEN NEW.feed = 'community' BEGIN
      INSERT INTO notification_preference (membership_id, detail, muted)
      SELECT membership_id, 'private', 1 FROM virtue_crew_import_identity
      WHERE community_id = NEW.community_id AND source_id = 4; END`, reason: "destination-write-failed" },
  ];
  for (const { trigger, reason } of cases) {
    db.$client.exec(`CREATE TEMP TRIGGER break_mute ${trigger}`);
    const refused = importIdentities(db, source, "commit");
    expect(refused).toMatchObject({ outcome: "refused", issues: [{ reason }, ...dry.issues],
      counts: { communityChatMutes: unresolved, announcementMutes: unresolved },
      destination: { communityChatMutes: 0, announcementMutes: 0, directMutes: 0, meetupMappings: 0 } });
    expect(JSON.stringify(refused)).not.toContain("private synthetic detail");
    expectEmptyDestination();
    db.$client.exec("DROP TRIGGER break_mute");
  }
  const repaired = importIdentities(db, source, "commit");
  expect(repaired.outcome).toBe("committed");
  expect(repaired.destination).toEqual(dry.checkedDestination);
  expect(db.$client.pragma("foreign_key_check")).toEqual([]);
});
