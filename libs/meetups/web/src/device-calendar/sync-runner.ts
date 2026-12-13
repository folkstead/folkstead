import type { DeviceCalendar } from "./device-calendar";
import type { CalendarLink, LinkStore } from "./link-store";
import { calendarEvent, calendarFingerprint, planCalendarSync } from "./sync-plan";
import type { CalendarOperation, MeetupSnapshot } from "./sync-plan";

export type CalendarSync = {
  /** Adds a Meetup the member chose. Calendar access must already be granted. Rejects if the event could not be created or remembered. */
  add(communityId: string, meetup: { id: string; title: string; startAt: string; durationMinutes: number }, url: string): Promise<void>;
  /** Brings every tracked event up to date, loading each tracked Meetup. Never rejects. */
  syncAll(): Promise<void>;
  /** Brings one Meetup's event up to date from a snapshot the caller already has. Never rejects. */
  syncMeetup(snapshot: MeetupSnapshot): Promise<void>;
};

type Deps = {
  calendar: DeviceCalendar;
  store: LinkStore;
  /** Resolves the Meetup's current state; "signed-out" when the session ended; undefined when it cannot be known right now. */
  loadMeetup(communityId: string, meetupId: string): Promise<MeetupSnapshot | "signed-out" | undefined>;
  /**
   * Communities to leave alone this run, such as those with Meetups off, where every Meetup answers 404 and would read as gone.
   * Undefined when that cannot be known right now, and then nothing is touched.
   */
  skippedCommunities(): Promise<ReadonlySet<string> | undefined>;
  now?: () => number;
};

/** Keeps phone calendar events current. Every call runs one at a time so a resume sync and a tap cannot create duplicates. */
export function createCalendarSync(deps: Deps): CalendarSync {
  const { calendar, store } = deps;
  const now = deps.now ?? (() => Date.now());
  let tail: Promise<unknown> = Promise.resolve();
  function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = tail.then(task);
    tail = run.catch(() => undefined);
    return run;
  }

  async function apply(operation: CalendarOperation) {
    const { link } = operation;
    try {
      if (operation.kind === "update") {
        await calendar.update(link.eventId, operation.event);
        store.save({ communityId: link.communityId, meetupId: link.meetupId, eventId: link.eventId, startAt: operation.event.startAt, url: link.url, fingerprint: operation.fingerprint });
      } else if (operation.kind === "remove") {
        await calendar.remove(link.eventId);
        store.forget(link.communityId, link.meetupId);
      } else {
        store.forget(link.communityId, link.meetupId);
      }
    } catch {
      // Leave the link as it was; the next sync retries.
    }
  }

  async function reconcile(links: CalendarLink[], snapshots: MeetupSnapshot[]) {
    if (!links.length || (await calendar.access()) !== "granted") return;
    const checked: CalendarLink[] = [];
    const missingEventIds = new Set<string>();
    for (const link of links) {
      try {
        if (!(await calendar.exists(link.eventId))) missingEventIds.add(link.eventId);
        checked.push(link);
      } catch {
        // Unknown this run; leave the link alone.
      }
    }
    for (const operation of planCalendarSync(checked, snapshots, { now: now(), missingEventIds })) await apply(operation);
  }

  return {
    add: (communityId, meetup, url) =>
      enqueue(async () => {
        const existing = store.find(communityId, meetup.id);
        if (existing && (await calendar.exists(existing.eventId))) return;
        const event = calendarEvent(meetup, url);
        const eventId = await calendar.create(event);
        try {
          store.save({ communityId, meetupId: meetup.id, eventId, startAt: event.startAt, url, fingerprint: calendarFingerprint(event) });
        } catch (error) {
          await calendar.remove(eventId).catch(() => undefined);
          throw error;
        }
      }),
    syncAll: () =>
      enqueue(async () => {
        try {
          const tracked = store.list();
          if (!tracked.length || (await calendar.access()) !== "granted") return;
          const skipped = await deps.skippedCommunities();
          if (!skipped) return;
          // A skipped community's links are kept as they are, so syncing resumes when Meetups is turned on again.
          const links = tracked.filter((link) => !skipped.has(link.communityId));
          const snapshots: MeetupSnapshot[] = [];
          for (const link of links) {
            try {
              const loaded = await deps.loadMeetup(link.communityId, link.meetupId);
              if (loaded === "signed-out") return;
              if (loaded) snapshots.push(loaded);
            } catch {
              // Unknown this run.
            }
          }
          await reconcile(links, snapshots);
        } catch {
          // Syncing never rejects.
        }
      }),
    syncMeetup: (snapshot) =>
      enqueue(async () => {
        try {
          const link = store.find(snapshot.communityId, snapshot.meetupId);
          if (link) await reconcile([link], [snapshot]);
        } catch {
          // Syncing never rejects.
        }
      }),
  };
}
