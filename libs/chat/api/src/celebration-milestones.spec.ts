import { describe, expect, it } from "vitest";
import { celebrationMilestoneLabel } from "#contracts/chat";
import { celebrationDay, milestone, nextCelebrationAt } from "./celebration-milestones.js";

const at = (iso: string) => new Date(iso);

describe("milestone", () => {
  it("celebrates weeks one to four", () => {
    expect(milestone("2026-03-02", "2026-03-09")).toEqual({ unit: "week", count: 1 });
    expect(milestone("2026-03-02", "2026-03-16")).toEqual({ unit: "week", count: 2 });
    expect(milestone("2026-03-02", "2026-03-23")).toEqual({ unit: "week", count: 3 });
    expect(milestone("2026-03-02", "2026-03-30")).toEqual({ unit: "week", count: 4 });
  });

  it("celebrates nothing on other days, before the start, or on the start day", () => {
    for (const day of ["2026-03-02", "2026-03-03", "2026-03-08", "2026-03-10", "2026-03-31", "2026-04-01", "2026-03-01", "2025-01-01"]) {
      expect(milestone("2026-03-02", day), day).toBeUndefined();
    }
    // Five weeks is not a milestone, and neither is a day that is not a whole month later.
    expect(milestone("2026-03-02", "2026-04-06")).toBeUndefined();
  });

  it("celebrates each month on the start day and each year as a year", () => {
    expect(milestone("2026-03-02", "2026-04-02")).toEqual({ unit: "month", count: 1 });
    expect(milestone("2026-03-02", "2026-05-02")).toEqual({ unit: "month", count: 2 });
    expect(milestone("2026-03-02", "2027-02-02")).toEqual({ unit: "month", count: 11 });
    expect(milestone("2026-03-02", "2027-03-02")).toEqual({ unit: "year", count: 1 });
    expect(milestone("2026-03-02", "2027-04-02")).toEqual({ unit: "month", count: 13 });
    expect(milestone("2026-03-02", "2028-03-02")).toEqual({ unit: "year", count: 2 });
    expect(milestone("2026-03-02", "2036-03-02")).toEqual({ unit: "year", count: 10 });
  });

  it("clamps a month-end start to the shorter month and returns to the original day", () => {
    expect(milestone("2026-01-31", "2026-02-28")).toEqual({ unit: "month", count: 1 });
    expect(milestone("2026-01-31", "2026-02-27")).toBeUndefined();
    expect(milestone("2026-01-31", "2026-03-31")).toEqual({ unit: "month", count: 2 });
    expect(milestone("2026-01-31", "2026-03-28")).toBeUndefined();
    expect(milestone("2026-01-31", "2026-04-30")).toEqual({ unit: "month", count: 3 });
    // A leap year's February has a 29th.
    expect(milestone("2027-12-31", "2028-02-29")).toEqual({ unit: "month", count: 2 });
    expect(milestone("2027-12-31", "2028-02-28")).toBeUndefined();
    expect(milestone("2026-01-30", "2026-02-28")).toEqual({ unit: "month", count: 1 });
  });

  it("celebrates a February 29 start on February 28 in common years and February 29 in leap years", () => {
    expect(milestone("2024-02-29", "2025-02-28")).toEqual({ unit: "year", count: 1 });
    expect(milestone("2024-02-29", "2025-03-01")).toBeUndefined();
    expect(milestone("2024-02-29", "2026-02-28")).toEqual({ unit: "year", count: 2 });
    expect(milestone("2024-02-29", "2028-02-29")).toEqual({ unit: "year", count: 4 });
    expect(milestone("2024-02-29", "2028-02-28")).toBeUndefined();
    expect(milestone("2024-02-29", "2024-03-29")).toEqual({ unit: "month", count: 1 });
  });

  it("lets the month win when week four and month one fall on the same day", () => {
    // February 2026 has 28 days, so four weeks after February 1 is March 1, one month after.
    expect(milestone("2026-02-01", "2026-03-01")).toEqual({ unit: "month", count: 1 });
    expect(milestone("2026-02-01", "2026-02-22")).toEqual({ unit: "week", count: 3 });
    expect(milestone("2026-01-04", "2026-02-01")).toEqual({ unit: "week", count: 4 });
  });

  it("counts a start in a future year as no milestone yet", () => {
    expect(milestone("2030-01-01", "2026-03-01")).toBeUndefined();
  });

  it("rejects text that is not a calendar date", () => {
    expect(milestone("2026-02-30", "2026-03-09")).toBeUndefined();
    expect(milestone("02-29", "2026-03-09")).toBeUndefined();
    expect(milestone("2026-03-02", "soon")).toBeUndefined();
  });
});

describe("celebrationMilestoneLabel", () => {
  it("names the count and unit with the right plural", () => {
    expect(celebrationMilestoneLabel({ unit: "week", count: 1 })).toBe("1 week");
    expect(celebrationMilestoneLabel({ unit: "week", count: 3 })).toBe("3 weeks");
    expect(celebrationMilestoneLabel({ unit: "month", count: 1 })).toBe("1 month");
    expect(celebrationMilestoneLabel({ unit: "month", count: 13 })).toBe("13 months");
    expect(celebrationMilestoneLabel({ unit: "year", count: 1 })).toBe("1 year");
    expect(celebrationMilestoneLabel({ unit: "year", count: 2 })).toBe("2 years");
  });
});

describe("celebrationDay", () => {
  it("runs from 9:00 to 9:00 the next morning in the community's zone", () => {
    expect(celebrationDay(at("2026-03-10T08:59:59Z"), "UTC")).toBe("2026-03-09");
    expect(celebrationDay(at("2026-03-10T09:00:00Z"), "UTC")).toBe("2026-03-10");
    expect(celebrationDay(at("2026-03-10T23:59:59Z"), "UTC")).toBe("2026-03-10");
    expect(celebrationDay(at("2026-03-11T00:00:00Z"), "UTC")).toBe("2026-03-10");
  });

  it("uses the local date, not the UTC date", () => {
    // Auckland is UTC+13 in March 2026 (daylight time): 09:00 there is 20:00 UTC the day before.
    expect(celebrationDay(at("2026-03-09T19:59:59Z"), "Pacific/Auckland")).toBe("2026-03-09");
    expect(celebrationDay(at("2026-03-09T20:00:00Z"), "Pacific/Auckland")).toBe("2026-03-10");
    // New York is UTC-4 on March 10, 2026: 09:00 there is 13:00 UTC.
    expect(celebrationDay(at("2026-03-10T12:59:59Z"), "America/New_York")).toBe("2026-03-09");
    expect(celebrationDay(at("2026-03-10T13:00:00Z"), "America/New_York")).toBe("2026-03-10");
  });

  it("has no day for a zone it cannot read", () => {
    expect(celebrationDay(at("2026-03-10T09:00:00Z"), "Not/AZone")).toBeUndefined();
    expect(celebrationDay(at("2026-03-10T09:00:00Z"), "")).toBeUndefined();
  });
});

describe("nextCelebrationAt", () => {
  it("is the next 9:00 strictly after now", () => {
    expect(nextCelebrationAt(at("2026-03-10T08:00:00Z"), "UTC")).toEqual(at("2026-03-10T09:00:00Z"));
    expect(nextCelebrationAt(at("2026-03-10T09:00:00Z"), "UTC")).toEqual(at("2026-03-11T09:00:00Z"));
    expect(nextCelebrationAt(at("2026-03-10T09:00:01Z"), "UTC")).toEqual(at("2026-03-11T09:00:00Z"));
    expect(nextCelebrationAt(at("2026-03-10T23:30:00Z"), "UTC")).toEqual(at("2026-03-11T09:00:00Z"));
  });

  it("follows the zone, including a change of offset", () => {
    expect(nextCelebrationAt(at("2026-03-09T19:00:00Z"), "Pacific/Auckland")).toEqual(at("2026-03-09T20:00:00Z"));
    // The United States moved to daylight time on March 8, 2026, so 09:00 on March 9 is 13:00 UTC.
    expect(nextCelebrationAt(at("2026-03-09T00:00:00Z"), "America/New_York")).toEqual(at("2026-03-09T13:00:00Z"));
    // Clocks went forward at 02:00 on March 8: the morning of March 8 is 09:00 daylight time, 13:00 UTC.
    expect(nextCelebrationAt(at("2026-03-07T14:00:00Z"), "America/New_York")).toEqual(at("2026-03-08T13:00:00Z"));
  });

  it("is always a 9:00 that celebrationDay counts as the start of a new day", () => {
    for (const zone of ["UTC", "Pacific/Auckland", "America/New_York", "Europe/London", "Asia/Kolkata", "Australia/Lord_Howe"]) {
      let now = at("2026-03-05T00:00:00Z");
      for (let step = 0; step < 40; step += 1) {
        const next = nextCelebrationAt(now, zone);
        expect(next?.getTime(), zone).toBeGreaterThan(now.getTime());
        if (!next) break;
        const before = celebrationDay(new Date(next.getTime() - 1), zone);
        expect(celebrationDay(next, zone), zone + " " + next.toISOString()).not.toBe(before);
        now = next;
      }
    }
  });

  it("has no time for a zone it cannot read", () => {
    expect(nextCelebrationAt(at("2026-03-10T09:00:00Z"), "Not/AZone")).toBeUndefined();
  });
});
