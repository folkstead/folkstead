import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Community } from "@folkstead/contracts/community";
import type { MeetupDetail } from "@folkstead/contracts/meetup";
import { NoticeContext } from "#platform/web";
import type * as Platform from "#platform/web";

const platform = vi.hoisted(() => ({ native: false }));
vi.mock("#platform/web", async (importOriginal) => {
  const original = await importOriginal<typeof Platform>();
  return {
    ...original,
    get isNative() { return platform.native; },
    urls: { ...original.urls, share: (path: string) => "https://folkstead.app" + path, api: (path: string) => path },
  };
});

const calendar = vi.hoisted(() => ({
  access: vi.fn<() => Promise<string>>(),
  requestAccess: vi.fn<() => Promise<string>>(),
  create: vi.fn<(event: unknown) => Promise<string>>(),
  update: vi.fn<(id: string, event: unknown) => Promise<void>>(),
  remove: vi.fn<(id: string) => Promise<void>>(),
  exists: vi.fn<(id: string) => Promise<boolean>>(),
}));
const app = vi.hoisted(() => ({ onResume: undefined as (() => void) | undefined }));
vi.mock("@capacitor/app", () => ({
  App: { addListener: (_name: string, listener: () => void) => { app.onResume = listener; return Promise.resolve({ remove: () => Promise.resolve() }); } },
}));
vi.mock("./device-calendar/plugin-calendar", () => ({ pluginCalendar: calendar }));

import { calendarEvent, calendarFingerprint } from "./device-calendar/sync-plan";
import { createLinkStore } from "./device-calendar/link-store";
import { MeetupDetails } from "./meetup-details";

const community: Community = {
  id: "635e6d96-edfa-417a-976d-5e7df718e19f", slug: "sunday-table", name: "Sunday Table", purpose: "", guidelines: "", theme: "clay", timeZone: "UTC", hasLogo: false, features: ["members-directory", "meetups", "find-a-time", "meetup-feedback", "attendee-names", "chat"],
  membership: { displayName: "North", role: "member" },
};
const meetup: MeetupDetail = {
  id: "0e7a4c1f-6a63-4f7e-9d0e-2b1d8a3c5f10", title: "Recipe exchange", description: "", location: "", meetingUrl: "", arrivalNote: "", status: "confirmed", mode: "in-person",
  startAt: "2040-06-15T17:00:00.000Z", planningZone: "America/Los_Angeles", durationMinutes: 60, organizerDisplayName: null,
  version: 1, proposalRevision: 1, counts: { yes: 0, maybe: 0, no: 0 }, attendees: [], awaitingReplyCount: null, declineReasons: null,
  ownRsvp: { answer: null, participationMode: null, declineReason: null, version: 0 },
  ownAttendanceShown: true,
  canEdit: false, canReschedule: false, canConfirm: false, canCancel: false, canRsvp: false, canJoin: false, feedback: null,
};
const url = "https://folkstead.app/c/sunday-table/meetups/" + meetup.id;
const added = "In your phone’s calendar.";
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
    input === "/api/session" ? Response.json({ id: "account-a", email: "a@x.com" })
      : input === "/api/me/communities" ? Response.json([community]) : Response.json(server.detail),
  )));
  calendar.access.mockResolvedValue("granted");
  calendar.requestAccess.mockResolvedValue("granted");
  calendar.create.mockResolvedValue("event-1");
  calendar.update.mockResolvedValue(undefined);
  calendar.exists.mockResolvedValue(true);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  platform.native = false;
  window.localStorage.clear();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

async function show(detail: MeetupDetail = meetup, shown: Community = community) {
  const route = createRootRoute();
  const page = createRoute({
    getParentRoute: () => route, path: "/c/$slug/meetups/$meetupId",
    component: () => <NoticeContext.Provider value={notice}><MeetupDetails community={shown} initial={detail} account="a@x.com" /></NoticeContext.Provider>,
  });
  const router = createRouter({ routeTree: route.addChildren([page]), history: createMemoryHistory({ initialEntries: ["/c/sunday-table/meetups/" + detail.id] }) });
  await act(async () => { root.render(<RouterProvider router={router} />); await Promise.resolve(); });
}

const text = () => container.textContent ?? "";
const button = (label: string) => [...container.querySelectorAll("button")].find((item) => item.textContent === label);
async function tap(label: string) {
  const control = button(label);
  if (!control) throw new Error("Missing button: " + label);
  await act(async () => { control.click(); await Promise.resolve(); });
}
function link(overrides: Partial<MeetupDetail> = {}) {
  const event = calendarEvent({ ...meetup, ...overrides }, url);
  createLinkStore(window.localStorage, "a@x.com").save({ communityId: community.id, meetupId: meetup.id, eventId: "event-1", url, fingerprint: calendarFingerprint(event), startAt: event.startAt });
  return event;
}

describe("arrival note", () => {
  it("shows the organizer's note as plain text beside the location", async () => {
    await show({ ...meetup, location: "Library", arrivalNote: "Long table by the window.\n<b>Ask the front desk</b>" });
    const row = [...container.querySelectorAll(".meetup-facts > div")].find((item) => item.querySelector("dt")?.textContent === "Arrival note");
    expect(row?.querySelector("dd")?.textContent).toBe("Long table by the window.\n<b>Ask the front desk</b>");
    expect(row?.querySelector("b")).toBeNull();
  });

  it("leaves the section out when there is no note", async () => {
    await show({ ...meetup, location: "Library" });
    expect(text()).toContain("Location");
    expect(text()).not.toContain("Arrival note");
  });
});

describe("Welcome Buddies", () => {
  it.each(["confirmed", "cancelled", "proposed"] as const)("only suggests the arrival note for a confirmed Meetup (%s)", async (status) => {
    await show({ ...meetup, status, arrivalNote: "Look for the blue flag.", welcome: {
      canParticipate: false, volunteering: false, volunteers: [], incoming: [], greeting: null, ended: true,
    } });
    expect(text()).toContain("Your greeting is no longer arranged.");
    expect(text()).toContain("Look for the blue flag.");
    expect(text().includes("Use the arrival note to find the group.")).toBe(status === "confirmed");
  });

  it.each(["volunteer", "requester"] as const)("explains whether cancellation withdraws the offer for the %s", async (role) => {
    await show({ ...meetup, welcome: {
      canParticipate: true, volunteering: role === "volunteer", volunteers: [], incoming: [], ended: false,
      greeting: { id: meetup.id, status: "accepted", role, membershipId: community.id, displayName: "Mae" },
    } });
    await tap("Cancel greeting");
    expect(text()).toContain("Your RSVP stays the same.");
    expect(text().includes("This also withdraws your offer to greet someone.")).toBe(role === "volunteer");
  });
});

describe("private feedback", () => {
  it("leaves the panel out unless the Meetup carries feedback", async () => {
    await show();
    expect(container.querySelector('[aria-label="Private feedback"]')).toBeNull();
  });

  it("shows the panel for the organizer", async () => {
    await show({ ...meetup, feedback: { role: "organizer", notes: [] } });
    expect(container.querySelector('[aria-label="Private feedback"] h2')?.textContent).toBe("Private feedback");
    expect(text()).toContain("No feedback yet.");
  });
});

describe("with sub-features off", () => {
  const people: MeetupDetail["attendees"] = [{ displayName: "Dana", answer: "yes", participationMode: "in-person" }];
  const counted: MeetupDetail = { ...meetup, counts: { yes: 1, maybe: 0, no: 0 }, attendees: people };

  it("leaves out the Private feedback panel while Private Feedback is off", async () => {
    await show({ ...meetup, feedback: { role: "organizer", notes: [] } }, { ...community, features: ["members-directory", "meetups", "chat"] });
    expect(container.querySelector('[aria-label="Private feedback"]')).toBeNull();
  });

  it("names the attendees while Attendee Names is on", async () => {
    await show(counted);
    expect(container.querySelector(".meetup-attendees")?.textContent).toContain("Dana");
  });

  it("shows the counts and no names while Attendee Names is off", async () => {
    await show(counted, { ...community, features: ["members-directory", "meetups", "chat"] });
    expect(container.querySelector(".meetup-counts")?.textContent).toContain("1");
    expect(container.querySelector(".meetup-attendees")).toBeNull();
  });
});

describe("sharing into Chat", () => {
  it("offers Share in Community Chat while Chat is on", async () => {
    await show();
    expect(button("Share in Community Chat")).toBeDefined();
  });

  it("leaves Share in Community Chat out while Chat is off, and keeps the rest of the actions", async () => {
    await show(meetup, { ...community, features: community.features.filter((id) => id !== "chat") });
    expect(button("Share in Community Chat")).toBeUndefined();
    expect(button("Download calendar file")).toBeDefined();
  });
});

describe("in a browser", () => {
  it("offers the calendar file, not the phone calendar", async () => {
    await show();
    expect(button("Download calendar file")).toBeDefined();
    expect(button("Add to phone calendar")).toBeUndefined();
    expect(text()).toContain("This is a copy.");
  });
});

describe("in the app", () => {
  beforeEach(() => { platform.native = true; });

  it("adds a confirmed upcoming Meetup when access is granted", async () => {
    await show();
    expect(button("Download calendar file")).toBeUndefined();
    expect(text()).toContain("Folkstead updates the event when you open the app.");
    await tap("Add to phone calendar");
    expect(calendar.create).toHaveBeenCalledWith({ title: meetup.title, startAt: Date.parse(meetup.startAt), endAt: Date.parse(meetup.startAt) + 3_600_000, url });
    expect(calendar.requestAccess).not.toHaveBeenCalled();
    expect(text()).toContain(added);
    expect(button("Add to phone calendar")).toBeUndefined();
    expect(notice).toHaveBeenCalledWith("Added to your phone’s calendar.");
  });

  it("explains first, then requests access only after Continue", async () => {
    calendar.access.mockResolvedValue("prompt");
    await show();
    await tap("Add to phone calendar");
    expect(text()).toContain("Folkstead needs access to your calendar");
    expect(calendar.requestAccess).not.toHaveBeenCalled();
    await tap("Continue");
    expect(calendar.requestAccess).toHaveBeenCalledOnce();
    expect(calendar.create).toHaveBeenCalledOnce();
    expect(text()).toContain(added);
    expect(text()).not.toContain("Folkstead needs access");
  });

  it("shows the denied message and creates nothing when access is refused", async () => {
    calendar.access.mockResolvedValue("prompt");
    calendar.requestAccess.mockResolvedValue("denied");
    await show();
    await tap("Add to phone calendar");
    await tap("Continue");
    expect(container.querySelector("[role=alert]")?.textContent).toBe("Folkstead can’t add this meetup without calendar access. Try again, or allow calendar access for Folkstead in your phone’s settings.");
    expect(calendar.create).not.toHaveBeenCalled();
    expect(button("Add to phone calendar")).toBeDefined();
  });

  it("closes the explanation on Not now without requesting access", async () => {
    calendar.access.mockResolvedValue("prompt");
    await show();
    await tap("Add to phone calendar");
    await tap("Not now");
    expect(text()).not.toContain("Folkstead needs access");
    expect(calendar.requestAccess).not.toHaveBeenCalled();
    expect(button("Add to phone calendar")?.disabled).toBe(false);
  });

  it("keeps the button for a retry when adding fails", async () => {
    calendar.create.mockRejectedValueOnce(new Error("No calendars available"));
    await show();
    await tap("Add to phone calendar");
    expect(container.querySelector("[role=alert]")?.textContent).toBe("We couldn’t add this meetup to your phone’s calendar. Try again.");
    expect(text()).not.toContain(added);
    await tap("Add to phone calendar");
    expect(text()).toContain(added);
    expect(container.querySelector("[role=alert]")).toBeNull();
  });

  it.each([
    ["proposed", { status: "proposed" }],
    ["cancelled", { status: "cancelled" }],
    ["past", { startAt: "2020-06-15T17:00:00.000Z" }],
  ] as const)("offers nothing for a %s Meetup", async (_name, change) => {
    await show({ ...meetup, ...change });
    expect(button("Add to phone calendar")).toBeUndefined();
    expect(button("Download calendar file")).toBeUndefined();
    expect(text()).not.toContain(added);
  });

  it("shows an already linked Meetup as linked, even when it is back to proposed", async () => {
    link();
    await show({ ...meetup, status: "proposed" });
    expect(text()).toContain(added);
    expect(text()).toContain("If you delete it in your calendar, it won’t be added back.");
    expect(button("Add to phone calendar")).toBeUndefined();
  });

  it("updates the event when the Meetup's time changed", async () => {
    link();
    const startAt = "2040-06-16T18:00:00.000Z";
    await show({ ...meetup, startAt });
    expect(calendar.update).toHaveBeenCalledWith("event-1", { title: meetup.title, startAt: Date.parse(startAt), endAt: Date.parse(startAt) + 3_600_000, url });
  });

  it("goes back to offering the add button when the event was deleted and the app resumes", async () => {
    link();
    await show();
    expect(text()).toContain(added);
    calendar.exists.mockResolvedValue(false);
    await act(async () => { app.onResume?.(); await new Promise((done) => setTimeout(done, 20)); });
    expect(text()).not.toContain(added);
    expect(button("Add to phone calendar")).toBeDefined();
    expect(calendar.create).not.toHaveBeenCalled();
  });

  it("never writes the page's old copy back when the app resumes", async () => {
    link();
    await show();
    server.detail = { ...meetup, title: "Recipe swap" };
    await act(async () => { app.onResume?.(); await new Promise((done) => setTimeout(done, 20)); });
    expect(calendar.update).toHaveBeenCalled();
    expect(calendar.update.mock.calls.map(([, event]) => event)).toSatisfy((events: unknown[]) =>
      events.every((event) => typeof event === "object" && event !== null && "title" in event && event.title === "Recipe swap"));
    expect(text()).toContain("Recipe swap");
  });

  it("moves focus to Continue when the explanation opens, and back to the add button on Not now", async () => {
    calendar.access.mockResolvedValue("prompt");
    await show();
    await tap("Add to phone calendar");
    expect(document.activeElement).toBe(button("Continue"));
    await tap("Not now");
    expect(document.activeElement).toBe(button("Add to phone calendar"));
  });

  it("leaves the explanation open when the add button is tapped again", async () => {
    calendar.access.mockResolvedValue("prompt");
    await show();
    await tap("Add to phone calendar");
    await tap("Add to phone calendar");
    expect(button("Continue")).toBeDefined();
    expect(calendar.requestAccess).not.toHaveBeenCalled();
  });

  it("does not touch the calendar for a Meetup that is not linked", async () => {
    await show();
    expect(calendar.access).not.toHaveBeenCalled();
    expect(calendar.update).not.toHaveBeenCalled();
  });
});
