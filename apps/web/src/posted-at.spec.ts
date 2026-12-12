import { afterEach, describe, expect, it, vi } from "vitest";
import { formatMeetupStart } from "./features/meetups/meetup-time";
import { formatPostedAt } from "./posted-at";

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

describe("formatPostedAt", () => {
  it("shows a medium date with a short time and no zone name", () => {
    pinDefaults();
    const formatted = formatPostedAt(instant);
    expect(spaced(formatted)).toBe("Mar 14, 2026, 2:05 PM");
    expect(formatted).not.toMatch(zoneName);
  });
});

describe("formatMeetupStart", () => {
  it("shows the weekday, date, and time in the viewer's zone with no zone name", () => {
    pinDefaults();
    const formatted = formatMeetupStart(instant);
    expect(spaced(formatted)).toBe("Sat, Mar 14, 2026, 2:05 PM");
    expect(formatted).not.toMatch(zoneName);
  });
});
