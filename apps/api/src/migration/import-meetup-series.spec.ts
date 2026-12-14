import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, expect, it } from "vitest";
import { loadMeetupSeriesSchedule, nextMeetupSeriesSlot, projectMeetupSeries, projectedSeriesOrdinalAt } from "#meetups/api";
import { community, membership, user } from "#platform/api/schema";
import { openDatabase } from "../db/database.js";
import {
  chatMessage, meetup, meetupChangeNotice, meetupPushEvent, meetupRsvp, meetupSeries, meetupSeriesCancellation, meetupSeriesRule, pushJob,
  virtueCrewIdentity, virtueCrewMeetup, virtueCrewMeetupSeries,
} from "../db/schema.js";
import { importIdentities } from "./import-identities.js";
import { resolveImportedMeetupSeriesId } from "./import-meetup-series.js";
import { resolveImportedMeetupId } from "./import-meetups.js";
import { meetupHistoryFixture, meetupSeriesFixture } from "./synthetic-meetups.js";

let storage: ReturnType<typeof openDatabase>;
beforeEach(() => { storage = openDatabase(":memory:"); });
afterEach(() => storage.close());

const destination = {
  meetups: 4, meetupMappings: 4, meetupReplies: 5, meetupAttendanceNoticesDue: 0,
  meetupSeries: 2, meetupSeriesMappings: 2, meetupSeriesRules: 4, meetupSeriesCancellations: 2,
};
const now = new Date("2026-02-27T12:00:00Z");
const allMapped = (source: number) => ({ source, mapped: source, omitted: 0, unresolved: 0 });

function committedId(report: ReturnType<typeof importIdentities>) {
  expect(report.outcome).toBe("committed");
  if (!report.communityId) throw new Error("Expected a committed community ID");
  return report.communityId;
}

function meetupId(communityId: string, sourceId: number) {
  const id = resolveImportedMeetupId(storage.db, communityId, sourceId);
  if (!id) throw new Error("Expected a saved Meetup mapping");
  return id;
}

function state() {
  const { db } = storage;
  return {
    communities: db.select().from(community).all(), accounts: db.select().from(user).all(),
    memberships: db.select().from(membership).all(), identities: db.select().from(virtueCrewIdentity).all(),
    meetups: db.select().from(meetup).all(), replies: db.select().from(meetupRsvp).all(), mappings: db.select().from(virtueCrewMeetup).all(),
    series: db.select().from(meetupSeries).all(), rules: db.select().from(meetupSeriesRule).all(),
    cancellations: db.select().from(meetupSeriesCancellation).all(), seriesMappings: db.select().from(virtueCrewMeetupSeries).all(),
    chat: db.select().from(chatMessage).all(), changes: db.select().from(meetupChangeNotice).all(),
    pushes: db.select().from(pushJob).all(), meetupAlerts: db.select().from(meetupPushEvent).all(),
  };
}

it("keeps sparse ordinary Meetup links, crossed dates and revision-bound explicit replies", () => {
  const { db } = storage;
  const report = importIdentities(db, meetupSeriesFixture(), "commit");
  const communityId = committedId(report);
  expect(report).toMatchObject({
    counts: {
      meetups: allMapped(4), meetupReplies: allMapped(5), meetupSeries: allMapped(2),
      meetupSeriesRules: allMapped(4), meetupSeriesCancellations: allMapped(2),
    },
    destination,
    checkedDestination: destination,
  });
  expect(report.issues).toEqual([
    { reason: "unresolved-joining-details", source: { kind: "meetupSeries", id: 9 } },
    { reason: "unresolved-joining-details", source: { kind: "meetups", id: 51 } },
  ]);
  expect(JSON.stringify(report)).not.toMatch(/https:\/\/|fixture-only|Synthetic Sunday Series/);
  const { accounts, meetups, replies, mappings, identities } = state();
  expect(accounts.every(({ status }) => status === "staged")).toBe(true);
  const memberId = (id: number) => identities.find(({ sourceId }) => sourceId === id)?.membershipId;
  const weekly = resolveImportedMeetupSeriesId(db, communityId, 8);
  const daily = resolveImportedMeetupSeriesId(db, communityId, 9);
  const saved = [41, 43, 45, 51].map((id) => meetups.find((row) => row.id === meetupId(communityId, id)));
  expect(saved).toMatchObject([
    { seriesId: weekly, seriesOrdinal: 0, startAt: new Date("2026-03-01T10:30:15.125Z"), status: "confirmed", proposalRevision: 3,
      planningZone: "America/Los_Angeles", organizerId: memberId(1), arrivalNote: "Use the side entrance." },
    { seriesId: weekly, seriesOrdinal: 2, startAt: new Date("2026-03-11T22:00:00Z"), status: "cancelled", proposalRevision: 5 },
    { seriesId: weekly, seriesOrdinal: 4, startAt: new Date("2026-02-24T14:00:00.321Z"), status: "confirmed", proposalRevision: 4 },
    { seriesId: daily, seriesOrdinal: 3, startAt: new Date("2026-03-06T13:15:00Z"), status: "proposed", proposalRevision: 2,
      planningZone: "Asia/Kolkata", organizerId: memberId(7), mode: "online", meetingUrl: "" },
  ]);
  expect(mappings.find(({ sourceId }) => sourceId === 45)?.seriesAdjusted).toBe(true);
  expect(replies.map(({ meetupId, memberId, proposalRevision, answer, participationMode, chatNoticeDueAt }) =>
    [meetupId, memberId, proposalRevision, answer, participationMode, chatNoticeDueAt])).toEqual([
    [meetupId(communityId, 41), memberId(4), 2, "maybe", "in-person", null],
    [meetupId(communityId, 41), memberId(10), 3, "yes", "in-person", null],
    [meetupId(communityId, 43), memberId(10), 5, "no", null, null],
    [meetupId(communityId, 45), memberId(4), 4, "yes", "in-person", null],
    [meetupId(communityId, 51), memberId(7), 2, "yes", "online", null],
  ]);
  expect(state()).toMatchObject({ chat: [], changes: [], pushes: [], meetupAlerts: [] });
  expect(() => db.update(meetup).set({ seriesOrdinal: 5 }).where(eq(meetup.id, meetupId(communityId, 45))).run())
    .toThrow(/immutable/i);
});

it("projects only eligible unsaved dates across the cursor, clock change, range boundaries, end and stop", () => {
  const { db } = storage;
  const communityId = committedId(importIdentities(db, meetupSeriesFixture(), "commit"));
  function schedule(sourceId: number) {
    const id = resolveImportedMeetupSeriesId(db, communityId, sourceId);
    const row = id && loadMeetupSeriesSchedule(db, communityId, id);
    if (!row) throw new Error("Expected a scoped series mapping and schedule");
    return row;
  }
  const weekly = schedule(8);
  const daily = schedule(9);
  expect(weekly).toMatchObject({
    planningZone: "America/Los_Angeles", firstDate: "2026-03-01", nextOrdinal: 1, stopBeforeOrdinal: 4,
    rules: [
      { fromOrdinal: 0, frequency: "weekly", localStart: "2026-03-01T02:30:15.125" },
      { fromOrdinal: 2, frequency: "weekly", localStart: "2026-03-11T19:00", endDate: "2026-03-18",
        template: { title: "Synthetic Later Rule", arrivalNote: "Use the side entrance." } },
      { fromOrdinal: 4, frequency: "weekly", localStart: "2026-03-25T19:00" },
    ],
  });
  expect(weekly.cancelledOrdinals).toEqual(new Set([2]));
  expect(projectMeetupSeries(weekly, now)).toEqual([
    { ordinal: 1, localStart: "2026-03-08T02:30:15.125", adjusted: true,
      startAt: new Date("2026-03-08T10:30:15.125Z"), endAt: new Date("2026-03-08T11:30:15.125Z") },
    { ordinal: 3, localStart: "2026-03-18T19:00", adjusted: false,
      startAt: new Date("2026-03-19T02:00:00Z"), endAt: new Date("2026-03-19T03:30:00Z") },
  ]);
  expect(nextMeetupSeriesSlot(weekly, new Date("2026-03-02T12:00:00Z"))?.ordinal).toBe(1);
  expect(projectedSeriesOrdinalAt(weekly, new Date("2026-03-08T10:30:15.125Z"))).toBe(1);
  expect(projectedSeriesOrdinalAt(weekly, new Date("2026-03-08T10:30:00.000Z"))).toBeUndefined();
  expect(daily).toMatchObject({ nextOrdinal: 1, stopBeforeOrdinal: null,
    rules: [{ fromOrdinal: 0, frequency: "daily", localStart: "2026-03-07T18:45", endDate: "2026-03-09", template: { meetingUrl: "" } }] });
  expect(daily.cancelledOrdinals).toEqual(new Set([1]));
  expect(projectMeetupSeries(daily, now)).toMatchObject([{ ordinal: 2, startAt: new Date("2026-03-09T13:15:00Z") }]);
  expect(state().meetups).toHaveLength(4);
});

it("reconciles dry run and scopes numeric links and replies after replay and import into a second community", () => {
  const { db } = storage;
  const source = meetupSeriesFixture();
  const before = state();
  expect(importIdentities(db, source, "dry-run")).toMatchObject({
    outcome: "dry-run", checkedDestination: destination, destination: { meetupSeries: 0, meetupMappings: 0 },
  });
  expect(state()).toEqual(before);
  const first = committedId(importIdentities(db, source, "commit"));
  const committed = state();
  const replay = importIdentities(db, source, "commit");
  expect(replay.outcome).toBe("refused");
  expect(replay.issues).toContainEqual({ reason: "target-slug-exists" });
  expect(state()).toEqual(committed);
  const second = committedId(importIdentities(db, meetupSeriesFixture("second"), "commit"));
  const firstSeries = resolveImportedMeetupSeriesId(db, first, 8);
  const secondSeries = resolveImportedMeetupSeriesId(db, second, 8);
  expect(firstSeries).toBeDefined();
  expect(secondSeries).toBeDefined();
  expect(firstSeries).not.toBe(secondSeries);
  expect(resolveImportedMeetupSeriesId(db, "missing", 8)).toBeUndefined();
  expect(meetupId(first, 41)).not.toBe(meetupId(second, 41));
  expect(() => db.update(virtueCrewMeetupSeries).set({ communityId: second, sourceId: 99 })
    .where(and(eq(virtueCrewMeetupSeries.communityId, first), eq(virtueCrewMeetupSeries.sourceId, 8))).run()).toThrow(/FOREIGN KEY/);
  const replyMembers = (communityId: string) => db.select({ memberId: meetupRsvp.memberId }).from(meetupRsvp)
    .where(and(eq(meetupRsvp.communityId, communityId), eq(meetupRsvp.meetupId, meetupId(communityId, 41)))).all();
  expect(replyMembers(first)).toHaveLength(2);
  expect(replyMembers(second)).toHaveLength(2);
  expect(replyMembers(first).map(({ memberId }) => memberId)).not.toEqual(replyMembers(second).map(({ memberId }) => memberId));
});

it("rolls back series, mappings and identities on late write failure or reconciliation mismatch in a populated destination", () => {
  const { db } = storage;
  committedId(importIdentities(db, meetupHistoryFixture("second"), "commit"));
  const source = meetupSeriesFixture();
  const before = state();
  for (const [statement, reason] of [
    ["ABORT, 'synthetic private error'", "destination-write-failed"],
    ["IGNORE", "destination-mismatch"],
  ] as const) {
    db.$client.exec(`CREATE TEMP TRIGGER fail_series_import BEFORE INSERT ON meetup_rsvp
      WHEN new.answer = 'no' BEGIN SELECT RAISE(${statement}); END`);
    const result = importIdentities(db, source, "commit");
    expect(result).toMatchObject({ outcome: "refused", destination: { meetupSeries: 0, meetups: 0 } });
    expect(result.issues).toContainEqual({ reason });
    expect(JSON.stringify(result)).not.toContain("synthetic private error");
    expect(state()).toEqual(before);
    db.$client.exec("DROP TRIGGER fail_series_import");
  }
  committedId(importIdentities(db, source, "commit"));
  expect(db.$client.pragma("foreign_key_check")).toEqual([]);
});

it("refuses inconsistent series ranges and missing or duplicate saved ordinal attachments", () => {
  const { db } = storage;
  const source = meetupSeriesFixture();
  const history = source.meetupHistory;
  const before = state();
  const badRange = history.series.map((row) => ({ ...row, rules: [...row.rules, ...row.rules] }));
  const missing = history.meetups.map((row) => row.id === 41 ? { ...row, seriesId: 999 } : row);
  const duplicate = history.meetups.map((row) => row.id === 45 ? { ...row, seriesOrdinal: 0 } : row);
  for (const [meetupHistory, reason] of [
    [{ ...history, series: badRange }, "invalid-meetup-series"],
    [{ ...history, meetups: missing }, "invalid-series-occurrence"],
    [{ ...history, meetups: duplicate }, "invalid-series-occurrence"],
  ] as const) {
    const report = importIdentities(db, { ...source, meetupHistory }, "commit");
    expect(report.outcome).toBe("refused");
    expect(report.issues.some((issue) => issue.reason === reason)).toBe(true);
    expect(state()).toEqual(before);
  }
});
