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
  expect(groups.map(({ heading, rows: grouped }) => [heading, grouped.length])).toEqual([
    ["Today", 2], ["Tomorrow", 1], ["Monday, Jan 4, 2027", 1], ["Today", 1],
  ]);
  expect(groupByDay([at("2026-12-14T09:00:00Z")], "UTC", Date.parse("2026-12-10T09:00:00Z"))[0]?.heading).toBe("Monday, Dec 14");
  expect(groupByDay([], "UTC", now)).toEqual([]);
});
