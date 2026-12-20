import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Community } from "@folkstead/contracts/community";
import type { MeetupDetail } from "@folkstead/contracts/meetup";
import { NoticeContext } from "#platform/web";
import type * as Platform from "#platform/web";

vi.mock("#platform/web", async (importOriginal) => {
  const original = await importOriginal<typeof Platform>();
  return { ...original, urls: { ...original.urls, share: (path: string) => "https://folkstead.app" + path, api: (path: string) => path } };
});

import { MeetupDetails } from "./meetup-details";

const community: Community = {
  id: "635e6d96-edfa-417a-976d-5e7df718e19f", slug: "sunday-table", name: "Sunday Table", purpose: "", guidelines: "", theme: "clay", timeZone: "UTC", hasLogo: false, features: ["members-directory", "meetups", "find-a-time", "meetup-feedback", "attendee-names", "chat"],
  membership: { displayName: "North", role: "member" },
};
const meetup: MeetupDetail = {
  id: "0e7a4c1f-6a63-4f7e-9d0e-2b1d8a3c5f10", title: "Recipe exchange", description: "", location: "Library", meetingUrl: "", arrivalNote: "", status: "proposed", mode: "in-person",
  startAt: "2040-06-15T17:00:00.000Z", planningZone: "UTC", durationMinutes: 60, organizerDisplayName: "Olive",
  version: 1, proposalRevision: 1, counts: { yes: 0, maybe: 0, no: 0 }, attendees: [], awaitingReplyCount: null, declineReasons: null,
  ownRsvp: { answer: null, participationMode: null, declineReason: null, version: 0 },
  ownAttendanceShown: true,
  canEdit: false, canReschedule: false, canConfirm: false, canCancel: false, canRsvp: true, canJoin: false, feedback: null,
};
const labels = { time: "The time doesn’t work", place: "The place doesn’t work", "not-this-time": "Not for me this time" } as const;
const server = { detail: meetup };
const notice = vi.fn<(message: string) => void>();

const container = document.createElement("div");
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
  document.body.append(container);
  root = createRoot(container);
  server.detail = meetup;
  vi.stubGlobal("fetch", vi.fn<typeof fetch>((input) => Promise.resolve(
    input === "/api/session" ? Response.json({ id: "account-a", email: "a@x.com" }) : Response.json(server.detail),
  )));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  window.localStorage.clear();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

async function show(detail: Partial<MeetupDetail> = {}) {
  const initial = { ...meetup, ...detail };
  server.detail = initial;
  const route = createRootRoute();
  const page = createRoute({
    getParentRoute: () => route, path: "/c/$slug/meetups/$meetupId",
    component: () => <NoticeContext.Provider value={notice}><MeetupDetails community={community} initial={initial} account="a@x.com" /></NoticeContext.Provider>,
  });
  const edit = createRoute({ getParentRoute: () => route, path: "/c/$slug/meetups/$meetupId/edit", component: () => <p>Edit form</p> });
  const router = createRouter({ routeTree: route.addChildren([page, edit]), history: createMemoryHistory({ initialEntries: ["/c/sunday-table/meetups/" + initial.id] }) });
  await act(async () => { root.render(<RouterProvider router={router} />); await Promise.resolve(); });
}

describe("totals for the organizer", () => {
  const totals = { time: 3, place: 1, notThisTime: 0, none: 2 };
  const organizer = { canRsvp: false, canReschedule: true, canEdit: true, counts: { yes: 1, maybe: 0, no: 6 }, declineReasons: totals };
  const rows = () => [...container.querySelectorAll(".decline-total-rows > div")].map((row) => row.textContent);

  it("shows each reason, the unexplained total, and that nobody is named", async () => {
    await show(organizer);
    const panel = container.querySelector(".decline-totals");
    expect(panel?.querySelector("h3")?.textContent).toBe("Why people said No");
    expect(rows()).toEqual([
      labels.time + "3", labels.place + "1", labels["not-this-time"] + "0", "No reason given2",
    ]);
    expect(panel?.textContent).toContain("Totals only. Nobody’s reason is shown.");
  });

  it("leaves out the place row for an online Meetup", async () => {
    await show({ ...organizer, mode: "online", location: "", meetingUrl: "https://meet.example.test/room", declineReasons: { ...totals, place: 0 } });
    expect(rows()).toEqual([labels.time + "3", labels["not-this-time"] + "0", "No reason given2"]);
  });

  it("stays out of sight when the viewer gets no totals or nobody said No", async () => {
    await show({ ...organizer, declineReasons: null });
    expect(container.querySelector(".decline-totals")).toBeNull();
    act(() => root.unmount());
    root = createRoot(container);
    await show({ ...organizer, counts: { yes: 1, maybe: 0, no: 0 }, declineReasons: { time: 0, place: 0, notThisTime: 0, none: 0 } });
    expect(container.querySelector(".decline-totals")).toBeNull();
    expect(container.querySelector(".decline-prompt")).toBeNull();
  });

  it("offers to change the time when it leads and the organizer can reschedule", async () => {
    await show(organizer);
    const prompt = container.querySelector(".decline-prompt");
    expect(prompt?.querySelector("p")?.textContent).toBe("Most who said No say the time doesn’t work.");
    const action = prompt?.querySelector("a");
    expect(action?.textContent).toBe("Change the time");
    expect(action?.getAttribute("href")).toBe("/c/sunday-table/meetups/" + meetup.id + "/edit");
  });

  it("shows owners the totals without the prompt", async () => {
    await show({ ...organizer, canReschedule: false });
    expect(container.querySelector(".decline-totals")).not.toBeNull();
    expect(container.querySelector(".decline-prompt")).toBeNull();
  });

  it.each([
    ["a tie with the place", { time: 2, place: 2, notThisTime: 0, none: 0 }],
    ["a tie with not this time", { time: 2, place: 0, notThisTime: 2, none: 0 }],
    ["another reason leading", { time: 1, place: 0, notThisTime: 3, none: 0 }],
    ["no reasons chosen", { time: 0, place: 0, notThisTime: 0, none: 4 }],
  ])("does not prompt for %s", async (_name, declineReasons) => {
    await show({ ...organizer, counts: { yes: 0, maybe: 0, no: 4 }, declineReasons });
    expect(container.querySelector(".decline-totals")).not.toBeNull();
    expect(container.querySelector(".decline-prompt")).toBeNull();
  });
});
