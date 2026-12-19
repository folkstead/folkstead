import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatCountdown, formatFullTime, formatNearDay, formatNearPosted, formatNearPostedInline, formatNearStart } from "./near-time";

const zone = "America/New_York";
/** Saturday, Dec 19, 2026, 9:00 AM in New York. */
const now = "2026-12-19T14:00:00Z";
const at = (clock: string) => Date.parse(clock);
/** ICU builds differ on whether a narrow no-break space precedes AM or PM. */
const spaced = (text: string) => text.replace(/\u202f/g, " ");

beforeEach(() => {
  const Native = Intl.DateTimeFormat;
  class English extends Native {
    constructor(locales?: Intl.LocalesArgument, options?: Intl.DateTimeFormatOptions) {
      super(locales ?? "en-US", options);
    }
  }
  vi.stubGlobal("Intl", { ...Intl, DateTimeFormat: English });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a start time", () => {
  it.each([
    ["later today", "2026-12-20T00:00:00Z", "Today, 7:00 PM"],
    ["earlier today", "2026-12-19T12:00:00Z", "Today, 7:00 AM"],
    ["the last minute of today", "2026-12-20T04:59:00Z", "Today, 11:59 PM"],
    ["local midnight", "2026-12-20T05:00:00Z", "Tomorrow, 12:00 AM"],
    ["tomorrow", "2026-12-21T00:00:00Z", "Tomorrow, 7:00 PM"],
    ["2 days ahead", "2026-12-21T16:00:00Z", "Monday, 11:00 AM"],
    ["6 days ahead", "2026-12-26T04:59:00Z", "Friday, 11:59 PM"],
    ["7 days ahead", "2026-12-26T05:00:00Z", "Sat, Dec 26, 12:00 AM"],
    ["9 days ahead", "2026-12-28T16:00:00Z", "Mon, Dec 28, 11:00 AM"],
    ["next year", "2027-01-04T16:00:00Z", "Mon, Jan 4, 2027, 11:00 AM"],
    ["yesterday", "2026-12-19T00:00:00Z", "Yesterday, 7:00 PM"],
    ["2 days ago", "2026-12-17T16:00:00Z", "Thu, Dec 17, 11:00 AM"],
    ["last year", "2025-12-19T16:00:00Z", "Fri, Dec 19, 2025, 11:00 AM"],
  ])("reads %s", (_name, start, expected) => {
    expect(spaced(formatNearStart(start, zone, at(now)))).toBe(expected);
  });

  it("names the day alone", () => {
    const days = ["2026-12-19T23:00:00Z", "2026-12-20T23:00:00Z", "2026-12-22T12:00:00Z", "2026-12-28T16:00:00Z", "2027-01-04T16:00:00Z"];
    expect(days.map((day) => formatNearDay(day, zone, at(now)))).toEqual(["Today", "Tomorrow", "Tuesday", "Mon, Dec 28", "Mon, Jan 4, 2027"]);
  });

  it("keeps the weekday across New Year, and adds the year only past the week", () => {
    const newYearsEve = at("2026-12-31T17:00:00Z");
    expect(formatNearDay("2027-01-01T17:00:00Z", zone, newYearsEve)).toBe("Tomorrow");
    expect(formatNearDay("2027-01-06T17:00:00Z", zone, newYearsEve)).toBe("Wednesday");
    expect(formatNearDay("2027-01-07T17:00:00Z", zone, newYearsEve)).toBe("Thu, Jan 7, 2027");
    expect(formatNearDay("2027-01-07T17:00:00Z", zone, at("2027-01-01T05:00:00Z"))).toBe("Thursday");
  });

  it("counts calendar days through a 23-hour and a 25-hour day", () => {
    // Clocks in New York go forward on Mar 8, 2026 and back on Nov 1, 2026.
    expect(spaced(formatNearStart("2026-03-09T04:30:00Z", zone, at("2026-03-08T05:30:00Z")))).toBe("Tomorrow, 12:30 AM");
    expect(formatNearDay("2026-03-09T03:59:00Z", zone, at("2026-03-08T05:00:00Z"))).toBe("Today");
    expect(formatNearDay("2026-11-02T04:59:00Z", zone, at("2026-11-01T04:00:00Z"))).toBe("Today");
    expect(formatNearDay("2026-11-02T05:00:00Z", zone, at("2026-11-01T04:00:00Z"))).toBe("Tomorrow");
  });

  it("reads in the viewer's zone, whatever zone the event was planned in", () => {
    // 7:00 PM on Saturday in New York is 9:00 AM on Sunday in Tokyo.
    const start = "2026-12-20T00:00:00Z";
    expect(spaced(formatNearStart(start, "America/New_York", at(now)))).toBe("Today, 7:00 PM");
    expect(spaced(formatNearStart(start, "Asia/Tokyo", at(now)))).toBe("Tomorrow, 9:00 AM");
  });
});

describe("a countdown", () => {
  it.each([
    ["yesterday", "2026-12-18T16:00:00Z", undefined, undefined],
    ["today", "2026-12-19T23:00:00Z", undefined, undefined],
    ["tomorrow", "2026-12-20T16:00:00Z", undefined, undefined],
    ["2 days ahead", "2026-12-21T16:00:00Z", "in 2 days", "in 2 days"],
    ["6 days ahead", "2026-12-25T16:00:00Z", "in 6 days", "in 6 days"],
    ["7 days ahead", "2026-12-26T16:00:00Z", undefined, "in 7 days"],
    ["14 days ahead", "2027-01-02T16:00:00Z", undefined, "in 14 days"],
    ["15 days ahead", "2027-01-03T16:00:00Z", undefined, undefined],
  ])("for %s stops after 6 days, or 14 when asked", (_name, start, list, page) => {
    expect(formatCountdown(start, zone, at(now))).toBe(list);
    expect(formatCountdown(start, zone, at(now), 14)).toBe(page);
  });
});

describe("a posted time", () => {
  it.each([
    ["a clock slightly behind the server's", "2026-12-19T14:00:20Z", "Just now"],
    ["this moment", "2026-12-19T14:00:00Z", "Just now"],
    ["59 seconds", "2026-12-19T13:59:01Z", "Just now"],
    ["1 minute", "2026-12-19T13:59:00Z", "1 min ago"],
    ["59 minutes", "2026-12-19T13:00:01Z", "59 min ago"],
    ["1 hour", "2026-12-19T13:00:00Z", "1 hr ago"],
    ["just after local midnight", "2026-12-19T05:00:00Z", "9 hr ago"],
    ["just before local midnight", "2026-12-19T04:59:59Z", "Yesterday"],
    ["the start of yesterday", "2026-12-18T05:00:00Z", "Yesterday"],
    ["2 days", "2026-12-18T04:59:59Z", "2 days ago"],
    ["6 days", "2026-12-13T05:00:00Z", "6 days ago"],
    ["7 days", "2026-12-13T04:59:59Z", "Dec 12"],
    ["earlier this year", "2026-12-03T14:00:00Z", "Dec 3"],
    ["last year", "2025-12-03T14:00:00Z", "Dec 3, 2025"],
  ])("reads %s", (_name, posted, expected) => {
    expect(formatNearPosted(posted, zone, at(now))).toBe(expected);
  });

  it("keeps minutes over midnight and adds the year after New Year", () => {
    expect(formatNearPosted("2027-01-01T04:50:00Z", zone, at("2027-01-01T05:10:00Z"))).toBe("20 min ago");
    expect(formatNearPosted("2026-12-30T17:00:00Z", zone, at("2027-01-02T17:00:00Z"))).toBe("3 days ago");
    expect(formatNearPosted("2026-12-20T17:00:00Z", zone, at("2027-01-02T17:00:00Z"))).toBe("Dec 20, 2026");
  });

  it("counts real hours on the day the clocks change", () => {
    // Midnight to noon on Mar 8, 2026 is 11 hours in New York.
    expect(formatNearPosted("2026-03-08T05:00:00Z", zone, at("2026-03-08T16:00:00Z"))).toBe("11 hr ago");
    expect(formatNearPosted("2026-03-08T04:59:00Z", zone, at("2026-03-09T04:00:00Z"))).toBe("2 days ago");
  });

  it("lowercases only the words that can follow others in a line", () => {
    const inline = (posted: string) => formatNearPostedInline(posted, zone, at(now));
    expect(["2026-12-19T14:00:00Z", "2026-12-18T14:00:00Z", "2026-12-19T11:00:00Z", "2026-12-03T14:00:00Z"].map(inline))
      .toEqual(["just now", "yesterday", "3 hr ago", "Dec 3"]);
  });
});

it("spells out the full date in the viewer's zone with no zone name", () => {
  expect(spaced(formatFullTime("2026-12-28T16:00:00Z", zone))).toMatch(/^Monday, December 28, 2026(?: at|,) 11:00 AM$/);
});
