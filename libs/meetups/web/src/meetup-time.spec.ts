import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatMeetupStart, meetupDayAndHours, nextMeetupTime, plannedTime } from "./meetup-time";

const instant = "2026-03-14T18:05:00.000Z";
const zoneName = /\b(?:EDT|EST|GMT|UTC|ET)\b|America|New_York|[+-]\d{1,2}:?\d{2}\b/;

/** Pins the default locale and zone so the exact output can be compared. */
function pinDefaults() {
  const Native = Intl.DateTimeFormat;
  class Pinned extends Native {
    constructor(locales?: Intl.LocalesArgument, options?: Intl.DateTimeFormatOptions) {
      super(locales ?? "en-US", { timeZone: "America/New_York", ...options });
    }
  }
  vi.stubGlobal("Intl", { ...Intl, DateTimeFormat: Pinned });
}

/** ICU builds differ on whether a narrow no-break space precedes AM or PM. */
const spaced = (text: string) => text.replace(/\u202f/g, " ");

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("formatMeetupStart", () => {
  it("shows the weekday, date, and time in the viewer's zone with no zone name", () => {
    pinDefaults();
    const formatted = formatMeetupStart(instant);
    expect(spaced(formatted)).toBe("Sat, Mar 14, 2026, 2:05 PM");
    expect(formatted).not.toMatch(zoneName);
  });
});

describe("meetupDayAndHours", () => {
  const now = Date.parse("2026-03-01T12:00:00.000Z");
  const when = (startAt: string, durationMinutes: number) => {
    const { day, hours } = meetupDayAndHours({ startAt, durationMinutes }, "America/New_York", now);
    // ICU builds also differ on the spaces around the dash in a range.
    return [day, spaced(hours).replace(/\u2009/g, " ")];
  };
  beforeEach(pinDefaults);

  it("gives the whole day, then the hours, with the year only when it is another one", () => {
    expect(when("2026-03-14T18:00:00.000Z", 120)).toEqual(["Saturday, March 14", "2:00 – 4:00 PM"]);
    expect(when("2027-03-13T16:00:00.000Z", 120)).toEqual(["Saturday, March 13, 2027", "11:00 AM – 1:00 PM"]);
  });

  it("names the day it ends on after midnight, and both zones across a clock change", () => {
    expect(when("2026-03-15T03:00:00.000Z", 120)).toEqual(["Saturday, March 14", "11:00 PM – Sun, Mar 15, 1:00 AM"]);
    expect(when("2026-03-08T06:30:00.000Z", 60)).toEqual(["Sunday, March 8", "1:30 AM EST – 3:30 AM EDT"]);
  });
});

describe("nextMeetupTime", () => {
  const schedule = {
    status: "confirmed", startAt: "2026-03-01T14:30:00.000Z", durationMinutes: 60, planningZone: "America/New_York",
  } as const;
  const source = { ...schedule, viewerIsOrganizer: true } as const;
  const completedAt = Date.parse("2026-03-01T15:30:00.000Z");

  it("keeps the organizer's wall time one local week later across a clock change", () => {
    expect(nextMeetupTime(source, completedAt)).toEqual({ localStart: "2026-03-08T09:30", planningZone: "America/New_York" });
    expect(nextMeetupTime(source, Date.parse("2026-03-08T13:29:59.999Z"))).toBeDefined();
    expect(nextMeetupTime(source, Date.parse("2026-03-08T13:30:00.000Z"))).toBeUndefined();
    expect(nextMeetupTime(source, Date.parse("2026-04-01T00:00:00.000Z"))).toBeUndefined();
  });

  it("uses the source zone for calendar rollover even if the viewer is in a different zone", () => {
    pinDefaults();
    const newYear = { ...source, startAt: "2026-12-25T11:15:00.000Z", planningZone: "Pacific/Auckland" };
    expect(nextMeetupTime(newYear, Date.parse("2026-12-26T00:00:00.000Z")))
      .toEqual({ localStart: "2027-01-02T00:15", planningZone: "Pacific/Auckland" });
  });

  it("keeps a future skipped wall time available for correction", () => {
    const skipped = { ...source, startAt: "2026-03-01T07:30:00.000Z" };
    expect(nextMeetupTime(skipped, Date.parse("2026-03-08T06:59:59.999Z")))
      .toEqual({ localStart: "2026-03-08T02:30", planningZone: "America/New_York" });
    expect(nextMeetupTime(skipped, Date.parse("2026-03-08T07:00:00.000Z"))).toBeUndefined();
  });

  it("keeps a repeated wall time without choosing an occurrence", () => {
    const repeated = { ...source, startAt: "2026-10-25T05:30:00.000Z" };
    const expected = { localStart: "2026-11-01T01:30", planningZone: "America/New_York" };
    expect(nextMeetupTime(repeated, Date.parse("2026-11-01T05:00:00.000Z"))).toEqual(expected);
    expect(nextMeetupTime(repeated, Date.parse("2026-11-01T06:00:00.000Z"))).toEqual(expected);
    expect(nextMeetupTime(repeated, Date.parse("2026-11-01T06:30:00.000Z"))).toBeUndefined();
  });

  it("requires the organizer and a confirmed Meetup that has ended", () => {
    expect(nextMeetupTime(schedule, completedAt)).toBeUndefined();
    expect(nextMeetupTime({ ...source, status: "proposed" }, completedAt)).toBeUndefined();
    expect(nextMeetupTime({ ...source, status: "cancelled" }, completedAt)).toBeUndefined();
    expect(nextMeetupTime(source, completedAt - 1)).toBeUndefined();
  });
});

describe("plannedTime", () => {
  const now = Date.parse("2026-12-19T12:00:00Z");
  const planned = (startAt: string, minutes: number | undefined, zone = "America/New_York") => {
    const { day, time } = plannedTime(startAt, minutes, zone, now);
    return [day, time.replace(/\s+/g, " ")];
  };
  it("gives a date and the hours, with the year only when it is another one", () => {
    expect(planned("2026-12-20T19:00:00Z", 90)).toEqual(["Sun, Dec 20", "2:00 – 3:30 PM"]);
    expect(planned("2027-01-09T19:00:00Z", 90)).toEqual(["Sat, Jan 9, 2027", "2:00 – 3:30 PM"]);
    expect(planned("2026-12-20T19:00:00Z", undefined)).toEqual(["Sun, Dec 20", "2:00 PM"]);
  });
  it("names the day a late one ends on", () => {
    expect(planned("2026-12-20T04:00:00Z", 120)).toEqual(["Sat, Dec 19", "11:00 PM – Sun 1:00 AM"]);
  });
  it("names each zone when the clocks change in between", () => {
    expect(planned("2027-03-14T06:30:00Z", 60)).toEqual(["Sun, Mar 14, 2027", "1:30 AM EST – 3:30 AM EDT"]);
  });
});
