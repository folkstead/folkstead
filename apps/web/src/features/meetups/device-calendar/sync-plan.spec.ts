import { describe, expect, it } from "vitest";
import type { CalendarLink } from "./link-store";
import { calendarEvent, calendarFingerprint, planCalendarSync } from "./sync-plan";
import type { MeetupSnapshot } from "./sync-plan";

const now = Date.parse("2040-01-01T00:00:00.000Z");
const future = "2040-01-15T20:00:00.000Z";
const meetup = { title: "Garden", startAt: future, durationMinutes: 60 };
const url = "https://x/m1";
const fingerprint = calendarFingerprint(calendarEvent(meetup, url));
const link: CalendarLink = {
  account: "a", communityId: "c1", meetupId: "m1", eventId: "e1", startAt: Date.parse(future), url, fingerprint,
};
const started: CalendarLink = { ...link, startAt: now - 1000 };
const gone: MeetupSnapshot = { communityId: "c1", meetupId: "m1", state: "gone" };
const current = (over: Partial<Extract<MeetupSnapshot, { state: "current" }>> = {}, meetupId = "m1"): MeetupSnapshot => ({
  communityId: "c1", meetupId, state: "current", ...meetup, status: "confirmed", ...over,
});
const plan = (links: CalendarLink[], meetups: MeetupSnapshot[], missing: string[] = []) =>
  planCalendarSync(links, meetups, { now, missingEventIds: new Set(missing) });

describe("calendarEvent", () => {
  it("converts start and duration to epoch milliseconds", () => {
    expect(calendarEvent(meetup, url)).toEqual({
      title: "Garden", startAt: Date.parse(future), endAt: Date.parse(future) + 3_600_000, url,
    });
  });
  it("fingerprints differ when any fact differs", () => {
    const base = calendarEvent(meetup, url);
    const prints = [
      base, { ...base, title: "x" }, { ...base, startAt: base.startAt + 1 }, { ...base, endAt: base.endAt + 1 }, { ...base, url: "u" },
    ].map(calendarFingerprint);
    expect(new Set(prints).size).toBe(5);
    expect(calendarFingerprint(base)).toBe(calendarFingerprint({ ...base }));
  });
});

describe("planCalendarSync", () => {
  it("forgets a link whose device event was deleted, ahead of every other rule", () => {
    expect(plan([link], [current({ title: "New" })], ["e1"])).toEqual([{ kind: "forget", link }]);
    expect(plan([link], [{ communityId: "c1", meetupId: "m1", state: "gone" }], ["e1"])).toEqual([{ kind: "forget", link }]);
    expect(plan([link], [], ["e1"])).toEqual([{ kind: "forget", link }]);
  });
  it("does nothing when the state is unknown", () => {
    expect(plan([link], [])).toEqual([]);
  });
  it("removes a not-yet-started Meetup that is gone or cancelled", () => {
    expect(plan([link], [gone])).toEqual([{ kind: "remove", link }]);
    expect(plan([link], [current({ status: "cancelled" })])).toEqual([{ kind: "remove", link }]);
  });
  it("leaves the event of a Meetup that had already started when it is gone or cancelled", () => {
    expect(plan([started], [gone])).toEqual([{ kind: "forget", link: started }]);
    expect(plan([started], [current({ status: "cancelled" })])).toEqual([{ kind: "forget", link: started }]);
    const atStart: CalendarLink = { ...link, startAt: now };
    expect(plan([atStart], [gone])).toEqual([{ kind: "forget", link: atStart }]);
  });
  it("updates a Meetup rescheduled to the future even if the stored start has passed", () => {
    const result = plan([started], [current({ title: "Renamed" })]);
    expect(result.map((operation) => operation.kind)).toEqual(["update"]);
  });
  it("forgets a passed Meetup, changed or not, including exactly now", () => {
    expect(plan([link], [current({ startAt: "2030-01-01T00:00:00.000Z", title: "Renamed" })])).toEqual([{ kind: "forget", link }]);
    expect(plan([link], [current({ startAt: new Date(now).toISOString() })])).toEqual([{ kind: "forget", link }]);
  });
  it("updates a rename, reschedule, or duration change", () => {
    for (const change of [{ title: "Renamed" }, { startAt: "2040-01-16T20:00:00.000Z" }, { durationMinutes: 90 }]) {
      const snapshot = current(change);
      if (snapshot.state !== "current") throw new Error("unreachable");
      const event = calendarEvent(snapshot, url);
      expect(plan([link], [snapshot])).toEqual([{ kind: "update", link, event, fingerprint: calendarFingerprint(event) }]);
    }
  });
  it("keeps following a confirmed Meetup that returned to proposed", () => {
    const result = plan([link], [current({ status: "proposed", startAt: "2040-01-16T20:00:00.000Z" })]);
    expect(result.map((operation) => operation.kind)).toEqual(["update"]);
  });
  it("does nothing when unchanged", () => {
    expect(plan([link], [current()])).toEqual([]);
    expect(plan([link], [current({ status: "proposed" })])).toEqual([]);
  });
  it("ignores snapshots without a link", () => {
    expect(plan([], [current()])).toEqual([]);
    expect(plan([link], [{ ...current({ title: "x" }), meetupId: "other" }])).toEqual([]);
  });
  it("keeps the same Meetup id in two communities separate, one operation per link in link order", () => {
    const second: CalendarLink = { ...link, communityId: "c2", eventId: "e2" };
    const third: CalendarLink = { ...link, meetupId: "m3", eventId: "e3" };
    const result = plan([second, link, third], [
      current({ title: "Renamed" }),
      { communityId: "c2", meetupId: "m1", state: "gone" },
      current({ status: "cancelled" }, "m3"),
    ]);
    expect(result.map((operation) => [operation.kind, operation.link.eventId])).toEqual([["remove", "e2"], ["update", "e1"], ["remove", "e3"]]);
  });
});
