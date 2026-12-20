import { afterEach, expect, it, vi } from "vitest";
import { findTimeZones, sameTimeZone, timeZoneChoices, timeZoneCity, timeZoneNote, timeZoneOffset, timeZonePlaces, usableTimeZone } from "./time-zones";
import * as device from "./time-zone";

afterEach(() => { vi.restoreAllMocks(); });

const found = (search: string, current = "UTC") => findTimeZones(timeZonePlaces(current), search).map(({ zone }) => zone);

it("names a zone by its city under the current name", () => {
  expect(timeZoneCity("America/New_York")).toBe("New York");
  expect(timeZoneCity("America/Argentina/Buenos_Aires")).toBe("Buenos Aires");
  expect(timeZoneCity("Asia/Calcutta")).toBe("Kolkata");
  expect(timeZoneCity("UTC")).toBe("UTC");
});

it("finds a zone by city, region, any order of words, accents, and its earlier name", () => {
  expect(found("york")).toEqual(["America/New_York"]);
  expect(found("  NEW york ")).toEqual(["America/New_York"]);
  expect(found("são paulo")).toEqual(["America/Sao_Paulo"]);
  expect(found("argentina buenos")).toEqual(["America/Argentina/Buenos_Aires"]);
  expect(found("pacific auck")).toEqual(["Pacific/Auckland"]);
  expect(found("calcutta")).toEqual(["Asia/Kolkata"]);
  expect(found("kiev")).toEqual(["Europe/Kyiv"]);
  expect(found("europe").length).toBeGreaterThan(20);
  expect(found("nowhere at all")).toEqual([]);
});

it("lists the saved zone once, under its current name", () => {
  vi.spyOn(Intl, "supportedValuesOf").mockReturnValue(["Asia/Calcutta", "Europe/Paris"]);
  expect(timeZoneChoices("Asia/Calcutta")).toEqual(["Asia/Kolkata", "Europe/Paris", "UTC"]);
  expect(timeZoneChoices("Etc/Unlisted")).toContain("Etc/Unlisted");
  expect(timeZoneChoices("UTC", "US/Eastern", "Etc/UTC")).toEqual(["Asia/Kolkata", "Etc/UTC", "Europe/Paris", "US/Eastern", "UTC"]);
  expect(timeZonePlaces("Asia/Kolkata").map(({ city }) => city)).toEqual(["Kolkata", "Paris", "UTC"]);
});

it("keeps an old spelling when the browser does not know the current one", () => {
  const original = Intl.DateTimeFormat;
  vi.spyOn(Intl, "supportedValuesOf").mockReturnValue(["Europe/Kiev"]);
  vi.spyOn(Intl, "DateTimeFormat").mockImplementation(function format(locale, options) {
    if (options?.timeZone === "Europe/Kyiv") throw new RangeError("Invalid time zone");
    return new original(locale, options);
  });
  expect(timeZoneChoices("UTC")).toEqual(["Europe/Kiev", "UTC"]);
  expect(timeZoneCity("Europe/Kiev")).toBe("Kyiv");
  // A zone saved under the name this browser rejects is still one zone, under the name it accepts.
  expect(timeZoneChoices("Europe/Kyiv")).toEqual(["Europe/Kiev", "UTC"]);
  expect([usableTimeZone("Europe/Kyiv"), usableTimeZone("Europe/Kiev")]).toEqual(["Europe/Kiev", "Europe/Kiev"]);
  expect(found("kyiv", "Europe/Kyiv")).toEqual(["Europe/Kiev"]);
});

it("shows the difference from UTC at that moment", () => {
  const winter = Date.parse("2030-01-15T12:00:00Z");
  const summer = Date.parse("2030-07-15T12:00:00Z");
  expect(timeZoneOffset("America/New_York", winter)).toBe("UTC−05:00");
  expect(timeZoneOffset("America/New_York", summer)).toBe("UTC−04:00");
  expect(timeZoneOffset("Asia/Kolkata", winter)).toBe("UTC+05:30");
  expect(timeZoneOffset("UTC", winter)).toBe("UTC+00:00");
  expect(timeZoneOffset("Etc/Unlisted", winter)).toBeUndefined();
});

it("says when a zone is the community's or the device's, under either spelling", () => {
  vi.spyOn(device, "localZone").mockReturnValue("Asia/Calcutta");
  expect(timeZoneNote("Asia/Kolkata", "Europe/Paris")).toBe("this device’s zone");
  expect(timeZoneNote("Asia/Kolkata", "Asia/Kolkata")).toBe("the community’s zone and this device’s");
  expect(timeZoneNote("Europe/Paris", "Europe/Paris")).toBe("the community’s zone");
  expect(timeZoneNote("UTC", "Europe/Paris")).toBeUndefined();
  expect(sameTimeZone("Asia/Calcutta", "Asia/Kolkata")).toBe(true);
});
