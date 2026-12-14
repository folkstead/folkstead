import { afterEach, describe, expect, it, vi } from "vitest";
import type { MeetupDetail } from "@folkstead/contracts/meetup";

vi.mock("./plugin-calendar", () => ({ pluginCalendar: {} }));

import { calendarLinkExists, calendarSyncFor, createMeetupLoader, meetupSnapshot, skippedCommunities } from "./calendar-sync";
import { createLinkStore } from "./link-store";

const meetupId = "0e7a4c1f-6a63-4f7e-9d0e-2b1d8a3c5f10";
const detail: MeetupDetail = {
  id: meetupId, title: "Recipe exchange", description: "", location: "", meetingUrl: "", arrivalNote: "", status: "confirmed", mode: "in-person",
  startAt: "2040-06-15T17:00:00.000Z", planningZone: "America/Los_Angeles", durationMinutes: 60, organizerDisplayName: null,
  version: 1, proposalRevision: 1, counts: { yes: 0, maybe: 0, no: 0 }, attendees: [], awaitingReplyCount: null, declineReasons: null,
  ownRsvp: { answer: null, participationMode: null, declineReason: null, version: 0 },
  ownAttendanceShown: true,
  canEdit: false, canReschedule: false, canConfirm: false, canCancel: false, canRsvp: false, canJoin: false, feedback: null,
};
const meetupUrl = "/api/communities/c1/meetups/" + meetupId;

function respond(meetup: Response | Error, session: Response | Error = Response.json({ id: "account-a", email: "a@x.com" })) {
  const fetcher = vi.fn<typeof fetch>((input) => {
    const result = input === "/api/session" ? session : meetup;
    return result instanceof Error ? Promise.reject(result) : Promise.resolve(result.clone());
  });
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}
const failure = (status: number) => Response.json({}, { status });
const load = () => createMeetupLoader("  A@x.com ")("c1", meetupId);

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe("meetupSnapshot", () => {
  it("keeps only what the phone event needs", () => {
    expect(meetupSnapshot("c1", detail)).toEqual({
      communityId: "c1", meetupId, state: "current", title: "Recipe exchange", startAt: detail.startAt, durationMinutes: 60, status: "confirmed",
    });
  });
});

describe("loading a Meetup for sync", () => {
  it("returns the current snapshot", async () => {
    const fetcher = respond(Response.json(detail));
    await expect(load()).resolves.toEqual(meetupSnapshot("c1", detail));
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([meetupUrl]);
  });

  it("reports a 401 as signed out without checking the session", async () => {
    const fetcher = respond(failure(401));
    await expect(load()).resolves.toBe("signed-out");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it.each([403, 404])("reports a %s as gone when the session still belongs to the account", async (status) => {
    const fetcher = respond(failure(status));
    await expect(load()).resolves.toEqual({ communityId: "c1", meetupId, state: "gone" });
    expect(fetcher.mock.calls[1]).toEqual(["/api/session", { cache: "no-store" }]);
  });

  it.each([403, 404])("reports a %s as signed out when another account is signed in", async (status) => {
    respond(failure(status), Response.json({ id: "account-b", email: "b@x.com" }));
    await expect(load()).resolves.toBe("signed-out");
  });

  it("distinguishes two email-free accounts when deciding whether an event is gone", async () => {
    const loadEmailFree = () => createMeetupLoader("id:account-a")("c1", meetupId);
    respond(failure(404), Response.json({ id: "account-a", email: null }));
    await expect(loadEmailFree()).resolves.toMatchObject({ state: "gone" });
    respond(failure(404), Response.json({ id: "account-b", email: null }));
    await expect(loadEmailFree()).resolves.toBe("signed-out");
  });

  it("reports signed out when the session check is a 401", async () => {
    respond(failure(404), failure(401));
    await expect(load()).resolves.toBe("signed-out");
  });

  it.each([failure(500), new Error("offline")])("leaves the Meetup unknown when the session check fails another way", async (session) => {
    respond(failure(404), session);
    await expect(load()).resolves.toBeUndefined();
  });

  it.each([failure(500), failure(409), new Error("offline"), Response.json({ nope: true })])("treats any other failure as unknown", async (meetup) => {
    const fetcher = respond(meetup);
    await expect(load()).resolves.toBeUndefined();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});

describe("communities to leave alone", () => {
  const listed = (id: string, features: string[]) => ({
    id, slug: id, name: id, purpose: "", guidelines: "", theme: "clay", timeZone: "UTC", hasLogo: false, features,
    membership: { displayName: "North", role: "member" },
  });
  const ids = ["a4f1c0de-0000-4000-8000-000000000001", "a4f1c0de-0000-4000-8000-000000000002", "a4f1c0de-0000-4000-8000-000000000003"] as const;

  it("names the communities where Meetups is off, and not those where it is on or that are not listed", async () => {
    const fetcher = vi.fn<typeof fetch>(() => Promise.resolve(Response.json([listed(ids[0], ["meetups"]), listed(ids[1], ["members-directory"])])));
    vi.stubGlobal("fetch", fetcher);
    await expect(skippedCommunities()).resolves.toEqual(new Set([ids[1]]));
    expect(fetcher.mock.calls[0]?.[0]).toBe("/api/me/communities");
    expect(fetcher.mock.calls[0]?.[1]?.cache).toBe("no-store");
  });

  it("cannot be known when the list fails or is malformed", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(() => Promise.resolve(failure(500))));
    await expect(skippedCommunities()).resolves.toBeUndefined();
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(() => Promise.reject(new Error("offline"))));
    await expect(skippedCommunities()).resolves.toBeUndefined();
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(() => Promise.resolve(Response.json({ nope: true }))));
    await expect(skippedCommunities()).resolves.toBeUndefined();
  });
});

describe("account runners and links", () => {
  it("shares one runner per normalized account", () => {
    expect(calendarSyncFor("A@x.com ")).toBe(calendarSyncFor("a@x.com"));
    expect(calendarSyncFor("b@x.com")).not.toBe(calendarSyncFor("a@x.com"));
  });

  it("finds a link for the account, community, and Meetup", () => {
    createLinkStore(window.localStorage, "a@x.com").save({ communityId: "c1", meetupId, eventId: "e", url: "u", fingerprint: "f", startAt: 0 });
    expect(calendarLinkExists("A@x.com", "c1", meetupId)).toBe(true);
    expect(calendarLinkExists("b@x.com", "c1", meetupId)).toBe(false);
    expect(calendarLinkExists("a@x.com", "c2", meetupId)).toBe(false);
  });
});
