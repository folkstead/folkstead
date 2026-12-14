import { expect, it } from "vitest";
import { timingSuppresses } from "./push-timing.js";

it.each([
  ["2026-12-14T05:59:59Z", "22:00", "08:00", false], // 21:59 the previous day
  ["2026-12-14T06:00:00Z", "22:00", "08:00", true],
  ["2026-12-14T08:00:00Z", "22:00", "08:00", true], // midnight
  ["2026-12-14T16:00:00Z", "22:00", "08:00", false],
  ["2026-12-14T16:00:00Z", "08:00", "10:00", true],
  ["2026-12-14T18:00:00Z", "08:00", "10:00", false],
  ["2026-03-08T09:59:00Z", "01:30", "02:30", true],
  ["2026-03-08T10:00:00Z", "01:30", "02:30", false], // clocks jump to 03:00
  ["2026-11-01T08:30:00Z", "01:30", "02:30", true],
  ["2026-11-01T09:30:00Z", "01:30", "02:30", true], // 01:30 occurs again
])("checks the local clock for %s in the interval %s to %s", (instant, quietFrom, quietUntil, expected) => {
  expect(timingSuppresses({ timeZone: "America/Los_Angeles", quietFrom, quietUntil, pausedUntil: null }, new Date(instant))).toBe(expected);
});

it("expires a pause at its exact instant regardless of the time zone", () => {
  const pausedUntil = new Date("2026-11-01T09:30:00Z");
  const device = { quietFrom: null, quietUntil: null, pausedUntil, timeZone: "America/Los_Angeles" };
  expect(timingSuppresses(device, new Date("2026-11-01T09:29:59.999Z"))).toBe(true);
  expect(timingSuppresses({ ...device, timeZone: "Pacific/Auckland" }, pausedUntil)).toBe(false);
});
