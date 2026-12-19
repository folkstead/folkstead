import { expect, it } from "vitest";
import { groupByDay } from "./day-groups";

const at = (startAt: string) => ({ startAt });

it("names days from the viewer's zone, so the same instant is Today in one zone and Tomorrow in another", () => {
  const now = Date.parse("2026-12-12T23:30:00Z");
  const rows = [at("2026-12-13T00:30:00Z"), at("2026-12-13T16:00:00Z")];
  expect(groupByDay(rows, "UTC", now).map(({ heading }) => heading)).toEqual(["Tomorrow"]);
  expect(groupByDay(rows, "Asia/Tokyo", now).map(({ heading }) => heading)).toEqual(["Today", "Tomorrow"]);
});

it("keeps the server's order, one group per day, and adds the year only when it is not the current one", () => {
  const now = Date.parse("2026-12-31T10:00:00Z");
  const rows = [at("2026-12-31T12:00:00Z"), at("2026-12-31T18:00:00Z"), at("2027-01-01T09:00:00Z"), at("2027-01-04T09:00:00Z"), at("2026-12-31T20:00:00Z")];
  const groups = groupByDay(rows, "UTC", now);
  expect(groups.map(({ heading, date, rows: grouped }) => [heading, date, grouped.length])).toEqual([
    ["Today", "Thu, Dec 31", 2], ["Tomorrow", "Fri, Jan 1, 2027", 1], ["Monday", "Jan 4, 2027", 1], ["Today", "Thu, Dec 31", 1],
  ]);
  expect(groupByDay([at("2026-12-14T09:00:00Z")], "UTC", Date.parse("2026-12-10T09:00:00Z"))[0]).toMatchObject({ heading: "Monday", date: "Dec 14" });
  expect(groupByDay([], "UTC", now)).toEqual([]);
});

it("splits days at the viewer's midnight when the clocks change, though the day is 23 or 25 hours long", () => {
  const zone = "America/New_York";
  // Clocks go forward on Mar 14, 2027 and back on Nov 7, 2027.
  for (const [now, rows] of [
    ["2027-03-13T17:00:00Z", ["2027-03-14T04:59:00Z", "2027-03-14T05:00:00Z", "2027-03-15T03:59:00Z", "2027-03-15T04:00:00Z"]],
    ["2027-11-06T16:00:00Z", ["2027-11-07T03:59:00Z", "2027-11-07T04:00:00Z", "2027-11-08T04:59:00Z", "2027-11-08T05:00:00Z"]],
  ] as const) {
    expect(groupByDay(rows.map(at), zone, Date.parse(now)).map(({ heading, rows: grouped }) => [heading, grouped.length]), now)
      .toEqual([["Today", 1], ["Tomorrow", 2], ["Monday", 1]]);
  }
});
