import { expect, it } from "vitest";
import { meetupTimeOptions } from "#contracts/meetup";
import { nextMeetupSeriesSlot, projectMeetupSeries } from "./meetup-series.js";

const rule = {
  fromOrdinal: 0, localStart: "2026-01-01T18:00", frequency: "daily", durationMinutes: 60, endDate: null,
} as const;
const series = {
  planningZone: "America/New_York", nextOrdinal: 0, stopBeforeOrdinal: null,
  savedOrdinals: new Set<number>(), cancelledOrdinals: new Set<number>(), rules: [rule],
};
const dayBefore = new Date("2025-12-31T12:00Z");

it("projects exactly eight weeks from a future first date, at the same local time", () => {
  const daily = projectMeetupSeries(series, dayBefore);
  expect(daily).toHaveLength(56);
  expect(daily[0]).toEqual({
    ordinal: 0, localStart: "2026-01-01T18:00", startAt: new Date("2026-01-01T23:00Z"),
    endAt: new Date("2026-01-02T00:00Z"), adjusted: false,
  });
  expect(daily.at(-1)).toMatchObject({ ordinal: 55, localStart: "2026-02-25T18:00" });

  const weekly = projectMeetupSeries({ ...series, rules: [{ ...rule, frequency: "weekly" }] }, dayBefore);
  expect(weekly.map(({ localStart }) => localStart)).toEqual([
    "2026-01-01T18:00", "2026-01-08T18:00", "2026-01-15T18:00", "2026-01-22T18:00",
    "2026-01-29T18:00", "2026-02-05T18:00", "2026-02-12T18:00", "2026-02-19T18:00",
  ]);
});

it("includes the end date, excludes the stop ordinal, and skips reserved dates without renumbering", () => {
  const schedule = {
    ...series, nextOrdinal: 1, savedOrdinals: new Set([0, 2, 4]), cancelledOrdinals: new Set([2, 5]),
    rules: [rule, { ...rule, fromOrdinal: 3, localStart: "2026-01-10T18:00", endDate: "2026-01-13" }],
  };
  const dates = (stopBeforeOrdinal: number | null) => projectMeetupSeries({ ...schedule, stopBeforeOrdinal }, dayBefore)
    .map(({ ordinal, localStart }) => [ordinal, localStart]);
  expect(dates(null)).toEqual([[1, "2026-01-02T18:00"], [3, "2026-01-10T18:00"], [6, "2026-01-13T18:00"]]);
  expect(dates(6)).toEqual([[1, "2026-01-02T18:00"], [3, "2026-01-10T18:00"]]);
  expect(dates(0)).toEqual([]);
});

it("orders re-anchored ranges by actual start, and finds today without walking the elapsed backlog", () => {
  const schedule = {
    ...series,
    rules: [
      { ...rule, localStart: "2000-01-01T18:00" },
      { ...rule, fromOrdinal: 9_499, localStart: "2026-01-01T16:00", endDate: "2026-01-02" },
    ],
  };
  // At exactly 16:00 locally, only the 18:00 date and tomorrow are still upcoming.
  expect(projectMeetupSeries(schedule, new Date("2026-01-01T21:00Z")).map(({ ordinal }) => ordinal))
    .toEqual([9_497, 9_500, 9_498]);
});

it("refills an outstanding date across local midnight and advances when its elapsed duration ends", () => {
  const schedule = {
    ...series, rules: [{ ...rule, localStart: "2026-01-01T23:30" }],
  };
  expect(nextMeetupSeriesSlot(schedule, new Date("2026-01-05T05:29Z"))).toMatchObject({
    ordinal: 3, startAt: new Date("2026-01-05T04:30Z"), endAt: new Date("2026-01-05T05:30Z"),
  });
  expect(nextMeetupSeriesSlot(schedule, new Date("2026-01-05T05:30Z"))).toMatchObject({ ordinal: 4 });
});

it.each([
  ["America/New_York", "2026-03-08T02:30", "2026-03-08T07:30Z", "2026-03-08T08:30Z", true],
  ["America/New_York", "2026-11-01T01:30", "2026-11-01T05:30Z", "2026-11-01T06:30Z", false],
  ["Australia/Lord_Howe", "2026-10-04T02:15", "2026-10-03T15:45Z", "2026-10-03T16:45Z", true],
  ["Australia/Lord_Howe", "2026-04-05T01:45", "2026-04-04T14:45Z", "2026-04-04T15:45Z", false],
])("projects %s at %s with the correct clock shift and elapsed duration", (planningZone, localStart, start, end, adjusted) => {
  const dates = projectMeetupSeries({ ...series, planningZone, rules: [{ ...rule, localStart }], stopBeforeOrdinal: 1 }, dayBefore);
  expect(dates).toEqual([{ ordinal: 0, localStart, startAt: new Date(start), endAt: new Date(end), adjusted }]);
  expect(meetupTimeOptions(localStart, planningZone)).toHaveLength(adjusted ? 0 : 2);
});

it("does not keep the adjusted hour on the next weekly date", () => {
  const dates = projectMeetupSeries({
    ...series, rules: [{ ...rule, localStart: "2026-03-01T02:30", frequency: "weekly", endDate: "2026-03-15" }],
  }, dayBefore);
  expect(dates.map(({ startAt }) => startAt)).toEqual([
    new Date("2026-03-01T07:30Z"), new Date("2026-03-08T07:30Z"), new Date("2026-03-15T06:30Z"),
  ]);
});
