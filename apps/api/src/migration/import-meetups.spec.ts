import { spawnSync } from "node:child_process";
import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, expect, it } from "vitest";
import { community, membership, user } from "#platform/api/schema";
import { openDatabase } from "../db/database.js";
import { account, chatMessage, meetup, meetupChangeNotice, meetupPushEvent, meetupRsvp, pushJob, session, virtueCrewIdentity, virtueCrewMeetup } from "../db/schema.js";
import { importIdentities } from "./import-identities.js";
import { resolveImportedMeetupId } from "./import-meetups.js";
import { meetupCrewDemoFixture, meetupHistoryFixture } from "./synthetic-meetups.js";

let storage: ReturnType<typeof openDatabase>;
beforeEach(() => { storage = openDatabase(":memory:"); });
afterEach(() => storage.close());

const checkedMeetups = { meetups: 3, meetupMappings: 3, meetupReplies: 4, meetupAttendanceNoticesDue: 0 };
const emptyMeetups = { meetups: 0, meetupMappings: 0, meetupReplies: 0, meetupAttendanceNoticesDue: 0 };
const fixtureClock = new Date("2026-01-05T12:00:00.000Z");
const meetupCounts = {
  meetups: { source: 6, mapped: 3, omitted: 1, unresolved: 2 },
  meetupReplies: { source: 7, mapped: 4, omitted: 1, unresolved: 2 },
};

function committedId(report: ReturnType<typeof importIdentities>) {
  expect(report.outcome).toBe("committed");
  if (!report.communityId) throw new Error("Expected a committed community ID");
  return report.communityId;
}

function meetupId(communityId: string, sourceId: number) {
  const id = resolveImportedMeetupId(storage.db, communityId, sourceId);
  if (!id) throw new Error("Expected a scoped Meetup mapping");
  return id;
}

function memberId(communityId: string, sourceId: number) {
  const row = storage.db.select().from(virtueCrewIdentity).where(and(
    eq(virtueCrewIdentity.communityId, communityId), eq(virtueCrewIdentity.sourceId, sourceId),
  )).get();
  if (!row) throw new Error("Expected a scoped membership mapping");
  return row.membershipId;
}

function state() {
  const db = storage.db;
  return {
    communities: db.select().from(community).all(), accounts: db.select().from(user).all(),
    memberships: db.select().from(membership).all(), identities: db.select().from(virtueCrewIdentity).all(),
    meetups: db.select().from(meetup).all(), replies: db.select().from(meetupRsvp).all(), mappings: db.select().from(virtueCrewMeetup).all(),
    chat: db.select().from(chatMessage).all(), pushes: db.select().from(pushJob).all(), changes: db.select().from(meetupChangeNotice).all(),
    meetupAlerts: db.select().from(meetupPushEvent).all(), credentials: db.select().from(account).all(), sessions: db.select().from(session).all(),
  };
}

it("imports timed ordinary Meetups and only their explicit replies", () => {
  const db = storage.db;
  const source = meetupHistoryFixture();
  const report = importIdentities(db, source, "commit");
  const communityId = committedId(report);
  expect(report).toMatchObject({ counts: meetupCounts, destination: checkedMeetups, checkedDestination: checkedMeetups });
  expect(report.issues).toEqual([
    { reason: "undated-meetup", source: { kind: "meetups", id: 30 } },
    { reason: "incomplete-meetup", source: { kind: "meetups", id: 31 } },
    { reason: "unmapped-reply-meetup", source: { kind: "meetupReplies", id: 30, memberId: 10 } },
    { reason: "unmapped-reply-meetup", source: { kind: "meetupReplies", id: 31, memberId: 10 } },
  ]);
  const past = meetupId(communityId, 21);
  const online = meetupId(communityId, 24);
  const proposed = meetupId(communityId, 27);
  expect(db.select().from(meetup).where(eq(meetup.id, past)).get()).toMatchObject({
    organizerId: memberId(communityId, 1), startAt: new Date("2025-11-02T08:30:00.123Z"),
    status: "confirmed", planningZone: "America/Los_Angeles", durationMinutes: 75, proposalRevision: 1,
    title: "Synthetic Meetup 21", description: "Synthetic private description", location: "Synthetic meeting spot, Synthetic street address",
    createdAt: new Date("2025-10-30T14:03:02.100Z"), updatedAt: fixtureClock,
  });
  expect(db.select().from(meetup).where(eq(meetup.id, online)).get()).toMatchObject({
    startAt: new Date("2026-01-08T14:00:00.000Z"), status: "confirmed", planningZone: "Asia/Kolkata", durationMinutes: 45,
    mode: "online", meetingUrl: "", proposalRevision: 3, createdAt: fixtureClock, updatedAt: fixtureClock,
  });
  expect(db.select().from(meetup).where(eq(meetup.id, proposed)).get()).toMatchObject({
    organizerId: memberId(communityId, 7), startAt: new Date("2026-01-09T20:00:00.000Z"), status: "proposed", proposalRevision: 1,
  });
  const replies = db.select().from(meetupRsvp).all();
  expect(replies).toHaveLength(4);
  expect(replies).toEqual(expect.arrayContaining([
    expect.objectContaining({ meetupId: past, memberId: memberId(communityId, 4), proposalRevision: 1, answer: "maybe", participationMode: "in-person" }),
    expect.objectContaining({ meetupId: online, memberId: memberId(communityId, 7), proposalRevision: 1, answer: "yes", participationMode: "online" }),
    expect.objectContaining({ meetupId: online, memberId: memberId(communityId, 10), proposalRevision: 3, answer: "yes", participationMode: "online" }),
    expect.objectContaining({ meetupId: proposed, memberId: memberId(communityId, 7), proposalRevision: 1, answer: "no", participationMode: null }),
  ]));
  expect(replies.every(({ chatNoticeDueAt, version, declineReason }) => chatNoticeDueAt === null && version === 1 && declineReason === null)).toBe(true);
  const currentOnlineReplies = db.select({ memberId: meetupRsvp.memberId }).from(meetupRsvp).innerJoin(meetup, and(
    eq(meetupRsvp.communityId, meetup.communityId), eq(meetupRsvp.meetupId, meetup.id), eq(meetupRsvp.proposalRevision, meetup.proposalRevision),
  )).where(eq(meetup.id, online)).all();
  expect(currentOnlineReplies).toEqual([{ memberId: memberId(communityId, 10) }]);
  for (const sourceId of [30, 31, 33]) expect(resolveImportedMeetupId(db, communityId, sourceId)).toBeUndefined();
  expect(state()).toMatchObject({ chat: [], pushes: [], meetupAlerts: [], changes: [], credentials: [], sessions: [] });
  expect(state().accounts.every(({ status }) => status === "staged")).toBe(true);
  for (const row of source.meetupHistory.meetups) {
    for (const value of [row.title, row.description, row.meetingSpot, row.meetingAddress, row.planningTimeZone, row.providerRoomUrl]) {
      if (value) expect(JSON.stringify(report)).not.toContain(value);
    }
  }
});

it("resolves the numeric part of an old Meetup link inside the destination community", () => {
  const db = storage.db;
  const first = committedId(importIdentities(db, meetupHistoryFixture(), "commit"));
  const second = committedId(importIdentities(db, meetupHistoryFixture("second"), "commit"));
  const oldLink = "/meetups/24";
  const sourceId = Number(oldLink.split("/").at(-1));
  const firstId = meetupId(first, sourceId);
  const secondId = meetupId(second, sourceId);
  expect(firstId).not.toBe(secondId);
  expect(resolveImportedMeetupId(db, "other-community", sourceId)).toBeUndefined();
  const firstMember = memberId(first, 10);
  const secondMember = memberId(second, 10);
  expect(firstMember).not.toBe(secondMember);
  for (const [communityId, id, member] of [[first, firstId, firstMember], [second, secondId, secondMember]] as const) {
    expect(db.select({ memberId: meetupRsvp.memberId }).from(meetupRsvp).where(and(
      eq(meetupRsvp.communityId, communityId), eq(meetupRsvp.meetupId, id), eq(meetupRsvp.proposalRevision, 3),
    )).all()).toEqual([{ memberId: member }]);
  }
  expect(() => db.update(virtueCrewMeetup).set({ communityId: second, sourceId: 999 })
    .where(eq(virtueCrewMeetup.meetupId, firstId)).run()).toThrow(/FOREIGN KEY/);
  expect(() => db.update(meetupRsvp).set({ memberId: secondMember })
    .where(eq(meetupRsvp.meetupId, firstId)).run()).toThrow(/FOREIGN KEY/);
});

it("reconciles the dry run, then refuses replay without changing committed history", () => {
  const source = meetupHistoryFixture();
  const db = storage.db;
  const before = state();
  const dryRun = importIdentities(db, source, "dry-run");
  expect(dryRun).toMatchObject({ outcome: "dry-run", counts: meetupCounts, destination: emptyMeetups, checkedDestination: checkedMeetups });
  expect(dryRun.communityId).toBeUndefined();
  expect(state()).toEqual(before);
  committedId(importIdentities(db, source, "commit"));
  const committed = state();
  const replay = importIdentities(db, source, "commit");
  expect(replay).toMatchObject({ outcome: "refused", destination: emptyMeetups, checkedDestination: emptyMeetups });
  expect(replay.issues).toContainEqual({ reason: "target-slug-exists" });
  expect(state()).toEqual(committed);
});

it("rolls back identity and Meetup writes after a late RSVP failure and permits retry", () => {
  const db = storage.db;
  const source = meetupHistoryFixture();
  committedId(importIdentities(db, meetupHistoryFixture("second"), "commit"));
  const before = state();
  const attemptedReplies: unknown[] = [];
  db.$client.function("record_rsvp_attempt", (answer: unknown) => { attemptedReplies.push(answer); });
  db.$client.exec(`CREATE TEMP TRIGGER fail_late_reply BEFORE INSERT ON meetup_rsvp BEGIN
      SELECT record_rsvp_attempt(new.answer);
      SELECT CASE WHEN new.answer = 'no' THEN RAISE(ABORT, 'synthetic-private-error') END;
    END;`);
  const report = importIdentities(db, source, "commit");
  expect(attemptedReplies).toEqual(["maybe", "yes", "yes", "no"]);
  expect(report).toMatchObject({ outcome: "refused", destination: emptyMeetups });
  expect(report.issues).toContainEqual({ reason: "destination-write-failed" });
  expect(JSON.stringify(report)).not.toContain("synthetic-private-error");
  expect(state()).toEqual(before);
  db.$client.exec("DROP TRIGGER fail_late_reply");
  committedId(importIdentities(db, source, "commit"));
});

it("refuses the import when the actual destination reply count differs", () => {
  const db = storage.db;
  const before = state();
  db.$client.exec(`CREATE TEMP TRIGGER drop_last_reply BEFORE INSERT ON meetup_rsvp
    WHEN new.answer = 'no' BEGIN SELECT RAISE(IGNORE); END;`);
  const report = importIdentities(db, meetupHistoryFixture(), "commit");
  expect(report).toMatchObject({
    outcome: "refused", destination: emptyMeetups, checkedDestination: { ...checkedMeetups, meetupReplies: 3 },
  });
  expect(report.issues).toContainEqual({ reason: "destination-mismatch" });
  expect(state()).toEqual(before);
});

it("reports invalid revision boundaries and cross-community-only source members as unresolved", () => {
  const source = meetupHistoryFixture();
  committedId(importIdentities(storage.db, meetupHistoryFixture("second"), "commit"));
  const maxLegacy = Number.MAX_SAFE_INTEGER - 1;
  const report = importIdentities(storage.db, {
    ...source, members: source.members.filter(({ id }) => id !== 7),
    meetupHistory: {
      meetups: source.meetupHistory.meetups.map((row) => ({
        ...row, proposalVersion: row.id === 21 ? -1 : row.id === 24 ? maxLegacy : row.proposalVersion,
      })),
      replies: [
        { meetupId: 24, memberId: 1, proposalVersion: maxLegacy + 1, answer: "no", chatNoticeDueAt: null },
        { meetupId: 24, memberId: 4, proposalVersion: -1, answer: "no", chatNoticeDueAt: null },
        { meetupId: 24, memberId: 7, proposalVersion: 0, answer: "no", chatNoticeDueAt: null },
        { meetupId: 24, memberId: 10, proposalVersion: maxLegacy, answer: "no", chatNoticeDueAt: null },
        { meetupId: 21, memberId: 4, proposalVersion: 0, answer: "no", chatNoticeDueAt: null },
      ],
    },
  }, "commit");
  const communityId = committedId(report);
  expect(report.issues).toEqual(expect.arrayContaining([
    { reason: "incomplete-meetup", source: { kind: "meetups", id: 21 } },
    { reason: "unmapped-meetup-organizer", source: { kind: "meetups", id: 27 } },
    { reason: "invalid-meetup-reply", source: { kind: "meetupReplies", id: 24, memberId: 1 } },
    { reason: "invalid-meetup-reply", source: { kind: "meetupReplies", id: 24, memberId: 4 } },
    { reason: "unmapped-reply-member", source: { kind: "meetupReplies", id: 24, memberId: 7 } },
  ]));
  expect(storage.db.select().from(meetup).where(eq(meetup.communityId, communityId)).all()).toMatchObject([{ proposalRevision: Number.MAX_SAFE_INTEGER }]);
  expect(storage.db.select().from(meetupRsvp).where(eq(meetupRsvp.communityId, communityId)).all()).toMatchObject([
    { proposalRevision: Number.MAX_SAFE_INTEGER, memberId: memberId(communityId, 10) },
  ]);
});

it("refuses duplicate legacy Meetup and reply keys even when reply revisions differ", () => {
  const source = meetupHistoryFixture();
  const db = storage.db;
  const before = state();
  const report = importIdentities(db, {
    ...source,
    meetupHistory: {
      meetups: [...source.meetupHistory.meetups, ...source.meetupHistory.meetups.filter(({ id }) => id === 21)],
      replies: [...source.meetupHistory.replies, { meetupId: 24, memberId: 7, proposalVersion: 2, answer: "no", chatNoticeDueAt: null }],
    },
  }, "commit");
  expect(report).toMatchObject({ outcome: "refused", destination: emptyMeetups });
  expect(report.issues).toEqual(expect.arrayContaining([
    { reason: "duplicate-meetup-id", source: { kind: "meetups", id: 21 } },
    { reason: "duplicate-meetup-reply", source: { kind: "meetupReplies", id: 24, memberId: 7 } },
  ]));
  expect(state()).toEqual(before);
});

it("reports undated crew-demo Meetups alongside the missing operator and schedules", () => {
  const report = importIdentities(storage.db, meetupCrewDemoFixture(), "commit");
  expect(report).toMatchObject({
    outcome: "refused", counts: { meetups: { source: 5, mapped: 0, omitted: 0, unresolved: 5 }, weeklySchedules: { unresolved: 35 } },
    issues: [{ reason: "missing-operator" }, ...[1, 2, 3].map((id) => ({ reason: "undated-meetup", source: { kind: "meetups", id } }))],
    destination: emptyMeetups,
  });
});

it("exposes the built-in Meetup fixture through the offline command", () => {
  const run = spawnSync(process.execPath, ["--import", "tsx", "apps/api/src/migration/run.ts", "--fixture", "meetups"], {
    encoding: "utf8", timeout: 15_000,
    env: { ...process.env, TSX_TSCONFIG_PATH: "apps/api/tsconfig.json" },
  });
  if (run.error) throw run.error;
  expect(run.status).toBe(0);
  expect(run.stderr).toBe("");
  expect(JSON.parse(run.stdout)).toMatchObject({ outcome: "dry-run", counts: meetupCounts, checkedDestination: checkedMeetups, destination: emptyMeetups });
  expect(run.stdout).not.toMatch(/fixture-only|Synthetic Meetup|https:\/\//);
}, 20_000);
