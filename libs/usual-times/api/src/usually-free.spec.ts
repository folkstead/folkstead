import { afterAll, beforeAll, expect, it } from "vitest";
import { openFeatureTestApp } from "#platform/api-testing";
import type { FeatureTestApp } from "#platform/api-testing";
import type { UsualTimeSlot } from "#usual-times/contracts";
import { accountUsualTimes } from "./schema.js";
import { usualCellsIn, usuallyFreeMembers } from "./usually-free.js";

const touched = (iso: string, durationMinutes: number, zone = "UTC") => [...usualCellsIn({ startAt: new Date(iso), durationMinutes }, zone)];

it("finds every day part a window touches, with an exclusive end", () => {
  // 2026-12-14 is a Monday.
  expect(touched("2026-12-14T11:00:00Z", 60)).toEqual(["mon:morning"]);
  expect(touched("2026-12-14T11:00:00Z", 61)).toEqual(["mon:morning", "mon:afternoon"]);
  expect(touched("2026-12-14T11:59:00Z", 2)).toEqual(["mon:morning", "mon:afternoon"]);
  expect(touched("2026-12-14T16:59:00Z", 1)).toEqual(["mon:afternoon"]);
  expect(touched("2026-12-14T11:30:00Z", 6 * 60)).toEqual(["mon:morning", "mon:afternoon", "mon:evening"]);
  expect(touched("2026-12-14T23:00:00Z", 120)).toEqual(["mon:evening", "tue:morning"]);
  expect(touched("2026-12-14T06:00:00Z", 24 * 60)).toEqual(["mon:morning", "mon:afternoon", "mon:evening", "tue:morning"]);
});

it("reads the window in the given zone, across quarter-hour offsets and clock changes", () => {
  expect(touched("2026-12-14T02:00:00Z", 60, "America/Los_Angeles")).toEqual(["sun:evening"]);
  // Noon in Kathmandu is 06:15 UTC.
  expect(touched("2026-12-14T05:10:00Z", 65, "Asia/Kathmandu")).toEqual(["mon:morning"]);
  expect(touched("2026-12-14T05:10:00Z", 66, "Asia/Kathmandu")).toEqual(["mon:morning", "mon:afternoon"]);
  // New York moves from UTC-5 to UTC-4 during this window, so local noon is 16:00 UTC.
  expect(touched("2026-03-08T06:30:00Z", 570, "America/New_York")).toEqual(["sun:morning"]);
  expect(touched("2026-03-08T06:30:00Z", 571, "America/New_York")).toEqual(["sun:morning", "sun:afternoon"]);
  expect(touched("2026-12-14T11:00:00Z", 60, "Not/AZone")).toEqual([]);
});

let app: FeatureTestApp;
beforeAll(async () => { app = await openFeatureTestApp(() => []); });
afterAll(async () => app?.close());

it("matches only members with a saved zone whose usual times cover the whole window", () => {
  const owner = app.register("free-owner@example.test");
  const communityId = app.createCommunity(owner, "Free times");
  const otherId = app.createCommunity(owner, "Other free times");
  const member = (name: string, saved?: { slots: UsualTimeSlot[]; timeZone: string | null }) => {
    const accountId = app.register(`free-${name}@example.test`);
    if (saved) app.db.insert(accountUsualTimes).values({ accountId, slots: JSON.stringify(saved.slots), timeZone: saved.timeZone, checkedAt: new Date() }).run();
    return { here: app.join(communityId, accountId, name), elsewhere: app.join(otherId, accountId, name) };
  };
  const afternoon: UsualTimeSlot = { day: "mon", part: "afternoon" };
  const evening: UsualTimeSlot = { day: "mon", part: "evening" };
  const both = member("both", { slots: [afternoon, evening], timeZone: "UTC" });
  const partial = member("partial", { slots: [afternoon], timeZone: "UTC" });
  // 16:00 to 18:00 UTC is Monday morning in Los Angeles.
  const west = member("west", { slots: [{ day: "mon", part: "morning" }], timeZone: "America/Los_Angeles" });
  const westOnUtcParts = member("west-utc", { slots: [afternoon, evening], timeZone: "America/Los_Angeles" });
  const noZone = member("no-zone", { slots: [afternoon, evening], timeZone: null });
  const badZone = member("bad-zone", { slots: [afternoon, evening], timeZone: "Not/AZone" });
  const empty = member("empty", { slots: [], timeZone: "UTC" });
  const none = member("none");
  const everyone = [both, partial, west, westOnUtcParts, noZone, badZone, empty, none].map(({ here }) => here);
  const window = { startAt: new Date("2026-12-14T16:00:00Z"), durationMinutes: 120 };
  const free = (ids: string[], scope = communityId) => app.db.transaction((tx) => [...usuallyFreeMembers(tx, scope, ids, window)].sort());
  expect(free(everyone)).toEqual([both.here, west.here].sort());
  expect(free([partial.here, both.here])).toEqual([both.here]);
  expect(free([both.elsewhere])).toEqual([]);
  expect(free([both.elsewhere], otherId)).toEqual([both.elsewhere]);
  expect(free([])).toEqual([]);
});
