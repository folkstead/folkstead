import type { DeviceCalendarEvent } from "./device-calendar";
import type { CalendarLink } from "./link-store";

/** What a tracked Meetup looks like now. "gone" means deleted, or the member can no longer see it. */
export type MeetupSnapshot =
  | { communityId: string; meetupId: string; state: "gone" }
  | { communityId: string; meetupId: string; state: "current"; title: string; startAt: string; durationMinutes: number;
      status: "proposed" | "confirmed" | "cancelled" };

export type CalendarOperation =
  | { kind: "update"; link: CalendarLink; event: DeviceCalendarEvent; fingerprint: string }
  /** Delete the device event, then stop tracking. */
  | { kind: "remove"; link: CalendarLink }
  /** Stop tracking; leave any device event alone. */
  | { kind: "forget"; link: CalendarLink };

/** The phone calendar event for a Meetup, with the same facts as the calendar file. */
export function calendarEvent(meetup: { title: string; startAt: string; durationMinutes: number }, url: string): DeviceCalendarEvent {
  const startAt = Date.parse(meetup.startAt);
  return { title: meetup.title, startAt, endAt: startAt + meetup.durationMinutes * 60_000, url };
}

/** A stable string that changes when any fact written to the device event changes. */
export function calendarFingerprint(event: DeviceCalendarEvent): string {
  return JSON.stringify([event.title, event.startAt, event.endAt, event.url]);
}

/** Decides what to do for each tracked link. Pure: the caller supplies the time and which device events are missing. */
export function planCalendarSync(
  links: readonly CalendarLink[],
  meetups: readonly MeetupSnapshot[],
  context: { now: number; missingEventIds: ReadonlySet<string> },
): CalendarOperation[] {
  const operations: CalendarOperation[] = [];
  for (const link of links) {
    if (context.missingEventIds.has(link.eventId)) {
      operations.push({ kind: "forget", link });
      continue;
    }
    const snapshot = meetups.find((meetup) => meetup.communityId === link.communityId && meetup.meetupId === link.meetupId);
    if (!snapshot) continue;
    if (snapshot.state === "gone" || snapshot.status === "cancelled") {
      // A Meetup that already started keeps its event; the gone snapshot has no start, so the link remembers it.
      operations.push({ kind: link.startAt <= context.now ? "forget" : "remove", link });
    } else if (Date.parse(snapshot.startAt) <= context.now) {
      operations.push({ kind: "forget", link });
    } else {
      const event = calendarEvent(snapshot, link.url);
      const fingerprint = calendarFingerprint(event);
      if (fingerprint !== link.fingerprint) operations.push({ kind: "update", link, event, fingerprint });
    }
  }
  return operations;
}
