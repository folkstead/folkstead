import type { MeetupDetail } from "@folkstead/contracts/meetup";
import { meetupDetailSchema } from "@folkstead/contracts/meetup";
import { areaOn } from "@folkstead/contracts/areas";
import { communitiesSchema } from "@folkstead/contracts/community";
import { accountStorageKey, api, ApiError, sessionSchema } from "#platform/web";
import { meetupPath } from "../resource";
import { createLinkStore } from "./link-store";
import { pluginCalendar } from "./plugin-calendar";
import { createCalendarSync } from "./sync-runner";
import type { CalendarSync } from "./sync-runner";
import type { MeetupSnapshot } from "./sync-plan";

const normalize = (account: string) => account.trim().toLowerCase();

export function meetupSnapshot(
  communityId: string,
  meetup: Pick<MeetupDetail, "id" | "title" | "startAt" | "durationMinutes" | "status">,
): MeetupSnapshot {
  const { title, startAt, durationMinutes, status } = meetup;
  return { communityId, meetupId: meetup.id, state: "current", title, startAt, durationMinutes, status };
}

/** A 403 or 404 only means the Meetup is gone for this member if the session still belongs to the account that is syncing. */
async function stillSignedIn(account: string): Promise<"yes" | "no" | "unknown"> {
  try {
    const session = await api("/api/session", sessionSchema, { cache: "no-store" });
    return normalize(accountStorageKey(session)) === normalize(account) ? "yes" : "no";
  } catch (error) {
    return error instanceof ApiError && error.status === 401 ? "no" : "unknown";
  }
}

export function createMeetupLoader(account: string) {
  return async (communityId: string, meetupId: string): Promise<MeetupSnapshot | "signed-out" | undefined> => {
    try {
      return meetupSnapshot(communityId, await api(meetupPath(communityId, meetupId), meetupDetailSchema));
    } catch (error) {
      if (!(error instanceof ApiError)) return undefined;
      if (error.status === 401) return "signed-out";
      if (error.status !== 403 && error.status !== 404) return undefined;
      const session = await stillSignedIn(account);
      if (session === "no") return "signed-out";
      return session === "yes" ? { communityId, meetupId, state: "gone" } : undefined;
    }
  };
}

/** The communities where Meetups is off; a community that is not listed (the member left) is not skipped, so its Meetups still resolve as gone. */
export async function skippedCommunities(): Promise<ReadonlySet<string> | undefined> {
  try {
    const communities = await api("/api/me/communities", communitiesSchema, { cache: "no-store" });
    return new Set(communities.filter(({ features }) => !areaOn(features, "meetups")).map(({ id }) => id));
  } catch {
    return undefined;
  }
}

const syncs = new Map<string, CalendarSync>();

/** One runner per account, so taps and syncs for that account run one at a time. */
export function calendarSyncFor(account: string): CalendarSync {
  const key = normalize(account);
  let sync = syncs.get(key);
  if (!sync) {
    sync = createCalendarSync({ calendar: pluginCalendar, store: createLinkStore(window.localStorage, account), loadMeetup: createMeetupLoader(account), skippedCommunities });
    syncs.set(key, sync);
  }
  return sync;
}

export function calendarLinkExists(account: string, communityId: string, meetupId: string): boolean {
  return createLinkStore(window.localStorage, account).find(communityId, meetupId) !== undefined;
}
