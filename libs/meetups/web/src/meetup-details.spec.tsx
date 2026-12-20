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
/** How the server answers the next writes. */
const writes: { answer: () => Response } = { answer: () => Response.json({ id: meetup.id }) };
const scrolled = vi.fn<(options: unknown) => void>();
const notice = vi.fn<(message: string) => void>();

const container = document.createElement("div");
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
  document.body.append(container);
  root = createRoot(container);
  server.detail = meetup;
  writes.answer = () => Response.json({ id: meetup.id });
  Element.prototype.scrollIntoView = scrolled;
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, init) => {
    await Promise.resolve();
    if (init?.method === "POST" || init?.method === "PUT") return writes.answer();
    return input === "/api/session" ? Response.json({ id: "account-a", email: "a@x.com" })
      : input === "/api/me/communities" ? Response.json([community]) : Response.json(server.detail);
  }));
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
const fact = (name: string) => [...container.querySelectorAll(".meetup-facts > div")].find((item) => item.querySelector("dt")?.textContent === name);
const button = (label: string) => [...container.querySelectorAll("button")].find((item) => item.textContent === label);
async function tap(label: string) {
  const control = button(label);
  if (!control) throw new Error("Missing button: " + label);
  await act(async () => { control.focus(); control.click(); await new Promise((done) => setTimeout(done, 0)); });
}
function link(overrides: Partial<MeetupDetail> = {}) {
  const event = calendarEvent({ ...meetup, ...overrides }, url);
  createLinkStore(window.localStorage, "a@x.com").save({ communityId: community.id, meetupId: meetup.id, eventId: "event-1", url, fingerprint: calendarFingerprint(event), startAt: event.startAt });
  return event;
}

describe("Who’s Coming", () => {
  const namesHint = "The counts include replies from people whose names aren’t shown.";
  const visible = { displayName: "Visible guest", answer: "maybe", participationMode: "in-person" } as const;

  it("shows the permitted names and explains the difference from the counts", async () => {
    await show({ ...meetup, counts: { yes: 1, maybe: 1, no: 1 }, attendees: [visible] });
    const section = container.querySelector(".meetup-coming");
    expect(section?.querySelector(".meetup-counts")?.textContent).toBe("1 going · 1 maybe · 1 can’t");
    expect(section?.textContent).toContain(namesHint);
    expect(section?.querySelectorAll(".meetup-attendees li")).toHaveLength(1);
    expect(section?.querySelector(".meetup-attendees")?.textContent).toContain("Visible guest");
    expect(section?.querySelector(".meetup-ratio-bar")).not.toBeNull();
  });

  it("keeps the counts and hides names when Attendee Names is off", async () => {
    await show({ ...meetup, counts: { yes: 0, maybe: 1, no: 0 }, attendees: [visible] }, {
      ...community, features: community.features.filter((feature) => feature !== "attendee-names"),
    });
    expect(text()).toContain("0 going · 1 maybe · 0 can’t");
    expect(text()).not.toContain("Visible guest");
    expect(text()).not.toContain(namesHint);
  });

  it("omits the hint when every Going or Maybe reply has a visible name", async () => {
    await show({ ...meetup, counts: { yes: 0, maybe: 1, no: 1 }, attendees: [visible] });
    expect(text()).toContain("Visible guest");
    expect(text()).not.toContain(namesHint);
  });

  it.each([null, 3])("uses a ratio bar for one reply only with a known total (%s awaiting)", async (awaitingReplyCount) => {
    await show({ ...meetup, counts: { yes: 1, maybe: 0, no: 0 }, awaitingReplyCount });
    const tally = container.querySelector(".meetup-tally");
    expect(tally?.textContent).toContain(namesHint);
    expect(tally?.textContent?.includes("3 haven’t replied")).toBe(awaitingReplyCount !== null);
    expect(tally?.querySelector(".meetup-ratio-bar") !== null).toBe(awaitingReplyCount !== null);
  });
});

describe("arrival note", () => {
  it("shows the organizer's note as plain text beside the location", async () => {
    await show({ ...meetup, location: "Library", arrivalNote: "Long table by the window.\n<b>Ask the front desk</b>" });
    const row = fact("Arrival note");
    expect(row?.querySelector("dd")?.textContent).toBe("Long table by the window.\n<b>Ask the front desk</b>");
    expect(row?.querySelector("b")).toBeNull();
  });

  it("leaves the section out when there is no note", async () => {
    await show({ ...meetup, location: "Library" });
    expect(fact("Where")?.querySelector("dd")?.textContent).toBe("Library");
    expect(fact("Arrival note")).toBeUndefined();
  });
});

describe("your meetup change", () => {
  const change = () => container.querySelector('[aria-label="Change to this meetup"]');

  it.each([
    { name: "a fresh reply is needed", answer: null, canRsvp: true, needsReply: true, carried: false, sentence: "Reply again for the updated meetup." },
    { name: "a Yes carried", answer: "yes", canRsvp: true, needsReply: false, carried: true, sentence: "Your Yes still stands." },
    { name: "a current answer exists", answer: "maybe", canRsvp: true, needsReply: false, carried: false, sentence: "Your reply is current." },
    { name: "replies closed", answer: null, canRsvp: false, needsReply: false, carried: false, sentence: "No new reply is needed." },
  ] as const)("shows the duration and reply state when $name", async ({ answer, canRsvp, needsReply, carried, sentence }) => {
    await show({
      ...meetup, canRsvp, durationMinutes: 90,
      ownRsvp: { answer, participationMode: answer ? "in-person" : null, declineReason: null, version: answer ? 1 : 0 },
      ownChangeNotice: {
        currentTime: null, currentDurationMinutes: 90, needsReply,
        change: {
          kind: "updated", fields: ["duration"], previousTime: null, previousDurationMinutes: 60,
          ...(carried ? { replyCarried: true } : {}),
        },
      },
    });
    expect(change()?.querySelector(".notice-status")?.textContent).toBe("Meetup updated");
    expect(change()?.textContent).toContain(sentence);
    expect([...change()?.querySelectorAll("dd") ?? []].map((item) => item.textContent)).toEqual(["60 minutes", "90 minutes"]);
  });

  it("accepts an older detail response with no notice even after a revision changes", async () => {
    await show({ ...meetup, version: 5, proposalRevision: 3, canRsvp: true });
    expect(change()).toBeNull();
    expect(button("Yes")).toBeDefined();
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
    expect(container.querySelector('[aria-label="Private feedback"] h2')?.textContent).toBe("Private Feedback");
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
    expect(container.querySelector(".meetup-counts")?.textContent).toBe("1 going · 0 maybe · 0 can’t");
    expect(container.querySelector(".meetup-attendees")).toBeNull();
  });
});

describe("the facts", () => {
  beforeEach(() => { vi.setSystemTime(new Date("2040-06-12T12:00:00.000Z")); });
  afterEach(() => { vi.useRealTimers(); });

  it("gives the whole day, the hours and a countdown, then where and who", async () => {
    await show({ ...meetup, location: "Library", organizerDisplayName: "Olive" });
    expect([...container.querySelectorAll(".meetup-facts dt")].map((item) => item.textContent)).toEqual(["When", "Where", "Organizer"]);
    expect(fact("When")?.querySelector("time")?.getAttribute("datetime")).toBe(meetup.startAt);
    expect(fact("When")?.textContent).toMatch(/Friday, June 15.*in 3 days$/);
    expect(fact("Organizer")?.querySelector("dd")?.textContent).toBe("Olive");
  });

  it("does not count down to a cancelled Meetup", async () => {
    await show({ ...meetup, status: "cancelled" });
    expect(text()).not.toContain("in 3 days");
  });
});

describe("who's coming", () => {
  const people: MeetupDetail["attendees"] = [
    { displayName: "Dana", answer: "yes", participationMode: "in-person" },
    { displayName: "North", answer: "maybe", participationMode: "online", isViewer: true },
  ];
  const counted: MeetupDetail = { ...meetup, counts: { yes: 1, maybe: 1, no: 0 }, attendees: people };
  const rows = () => [...container.querySelectorAll(".meetup-attendees > li")].map((row) => [...row.querySelectorAll(".item-title, .meta, .chip")].map((item) => item.textContent));

  it("puts the viewer's own row first, as You", async () => {
    await show(counted);
    expect(rows()).toEqual([["You", "Maybe"], ["Dana", "Going"]]);
    expect(container.querySelector(".meetup-attendees > li")?.hasAttribute("data-viewer")).toBe(true);
    expect(container.querySelectorAll("[data-viewer]")).toHaveLength(1);
  });

  it("adds no row for a member who has none", async () => {
    await show({ ...counted, ownRsvp: { answer: "yes", participationMode: "in-person", declineReason: null, version: 1 }, ownAttendanceShown: false, attendees: people.slice(0, 1) });
    expect(rows()).toEqual([["Dana", "Going"]]);
  });

  it("says how each member joins only for a hybrid Meetup", async () => {
    await show({ ...counted, mode: "hybrid" });
    expect(rows()).toEqual([["You", "Online", "Maybe"], ["Dana", "In person", "Going"]]);
  });

  it.each([[null, "1 going · 1 maybe · 0 can’t"], [1, "1 going · 1 maybe · 0 can’t · 1 hasn’t replied"], [9, "1 going · 1 maybe · 0 can’t · 9 haven’t replied"]])("counts those who have not replied only when the API says so (%s)", async (awaitingReplyCount, sentence) => {
    await show({ ...counted, awaitingReplyCount });
    expect(container.querySelector(".meetup-counts")?.textContent).toBe(sentence);
  });
});

describe("the tray", () => {
  const tray = () => container.querySelector(".tray");
  const proposed: MeetupDetail = { ...meetup, status: "proposed" };

  it("asks for a reply right after the facts", async () => {
    await show({ ...proposed, canRsvp: true });
    expect(tray()?.getAttribute("aria-label")).toBe("Your reply");
    expect(tray()?.textContent).toContain("Can you make it?");
    const facts = container.querySelector('[aria-label="Meetup details"]');
    expect(facts?.nextElementSibling?.firstElementChild).toBe(tray());
  });

  it("holds Confirm for an organizer who cannot reply, and nothing once there is nothing to decide", async () => {
    await show({ ...proposed, canConfirm: true });
    expect(tray()?.querySelector("button")?.textContent).toBe("Confirm meetup");
    expect(container.querySelectorAll(".tray")).toHaveLength(1);
    act(() => root.unmount());
    root = createRoot(container);
    await show(meetup);
    expect(tray()).toBeNull();
  });

  it("leaves a series organizer's reply in the tray and puts Confirm in the pills", async () => {
    await show({ ...proposed, canConfirm: true, canRsvp: true });
    expect(tray()?.textContent).not.toContain("Confirm meetup");
    expect(container.querySelector(".meetup-pills")?.textContent).toContain("Confirm meetup");
  });

  it("goes away with a line that says why when a reply finds the Meetup closed", async () => {
    await show({ ...proposed, canRsvp: true });
    server.detail = { ...meetup, status: "cancelled" };
    writes.answer = () => Response.json({ code: "MEETUP_ACTION_UNAVAILABLE" }, { status: 409 });
    await tap("Yes");
    expect(tray()).toBeNull();
    expect(document.activeElement?.textContent).toBe("This meetup no longer takes replies.");
    // An empty notice shows no toast.
    expect(notice.mock.calls).toEqual([[""]]);
  });
});

describe.each(["confirm", "cancel"] as const)("%s", (transition) => {
  const organized: MeetupDetail = { ...meetup, status: "proposed", canConfirm: true, canCancel: true, canEdit: true };
  const after: MeetupDetail = transition === "confirm" ? { ...organized, status: "confirmed", canConfirm: false, version: 2 } : { ...organized, status: "cancelled", canConfirm: false, canCancel: false, canEdit: false, version: 2 };
  const place = () => container.querySelector(transition === "confirm" ? ".tray" : '[aria-label="Cancel meetup"]');
  async function send() {
    if (transition === "confirm") return tap("Confirm meetup");
    await tap("Cancel meetup");
    await tap("Yes, cancel meetup");
  }
  const sent = () => vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === "POST");
  const keys = () => sent().map(([, init]) => new Headers(init?.headers).get("idempotency-key"));

  it("saves once and moves focus to the title", async () => {
    await show(organized);
    writes.answer = () => { server.detail = after; return Response.json({ id: meetup.id }); };
    await send();
    expect(sent()).toHaveLength(1);
    expect(notice).toHaveBeenCalledWith(transition === "confirm" ? "Meetup confirmed." : "Meetup cancelled.");
    expect(document.activeElement).toBe(container.querySelector("h1"));
    expect(place()).toBeNull();
  });

  it("says what happened where the button is when the answer is lost, and retries with the same key", async () => {
    await show(organized);
    writes.answer = () => { throw new TypeError("Failed to fetch"); };
    await send();
    expect(place()?.textContent).toContain("The change may have gone through. Retry this action to check.");
    expect(notice).not.toHaveBeenCalled();
    expect(transition === "confirm" || button("Keep meetup")?.disabled).toBe(true);
    writes.answer = () => { server.detail = after; return Response.json({ id: meetup.id }); };
    await tap(transition === "confirm" ? "Retry confirmation" : "Retry cancellation");
    expect(new Set(keys()).size).toBe(1);
    expect(sent()).toHaveLength(2);
    expect(notice).toHaveBeenCalledOnce();
  });

  it("asks for a fresh look when the Meetup changed first, and sends nothing until then", async () => {
    await show(organized);
    writes.answer = () => Response.json({ code: "MEETUP_STALE" }, { status: 409 });
    await send();
    expect(place()?.textContent).toContain("This meetup has changed.");
    server.detail = { ...organized, title: "Recipe swap", version: 2 };
    await tap("Refresh");
    expect(sent()).toHaveLength(1);
    await tap("I reviewed the latest meetup");
    expect(place()?.textContent ?? "").not.toContain("This meetup has changed.");
    await send();
    expect(sent()[1]?.[1]?.body).toBe(JSON.stringify({ expectedVersion: 2 }));
    expect(new Set(keys()).size).toBe(2);
  });
});

describe("the cancellation review", () => {
  const organized: MeetupDetail = { ...meetup, status: "proposed", canConfirm: true, canCancel: true };

  it("opens under the masthead with focus inside, holds Confirm, and gives focus back on Keep meetup", async () => {
    await show(organized);
    await tap("Cancel meetup");
    expect(document.activeElement).toBe(button("Yes, cancel meetup"));
    expect(scrolled).toHaveBeenCalledWith({ block: "start" });
    expect(button("Confirm meetup")?.disabled).toBe(true);
    await tap("Keep meetup");
    expect(container.querySelector('[aria-label="Cancel meetup"]')).toBeNull();
    expect(document.activeElement).toBe(button("Cancel meetup"));
    expect(button("Confirm meetup")?.disabled).toBe(false);
  });

  it("keeps its message when the Meetup can no longer be cancelled, until it is closed", async () => {
    await show(organized);
    server.detail = { ...meetup, status: "cancelled" };
    writes.answer = () => Response.json({ code: "MEETUP_ACTION_UNAVAILABLE" }, { status: 409 });
    await tap("Cancel meetup");
    await tap("Yes, cancel meetup");
    expect(container.querySelector('[aria-label="Cancel meetup"]')?.textContent).toContain("This meetup can no longer be cancelled.");
    await tap("Close");
    expect(container.querySelector('[aria-label="Cancel meetup"]')).toBeNull();
    // The button that opened it is gone.
    expect(document.activeElement).toBe(container.querySelector("h1"));
  });
});

describe("a confirmation the Meetup no longer takes", () => {
  const gone = "That action is no longer available for this meetup.";

  it.each([["an organizer", false, ".meetup-aside"], ["a series organizer, who replies in the tray", true, ".meetup-more"]] as const)("says so where the button was, without a tray, until %s refreshes", async (_who, canRsvp, place) => {
    await show({ ...meetup, status: "proposed", canConfirm: true, canRsvp });
    server.detail = { ...meetup, status: "cancelled" };
    writes.answer = () => Response.json({ code: "MEETUP_ACTION_UNAVAILABLE" }, { status: 409 });
    await tap("Confirm meetup");
    expect(container.querySelector(".tray")).toBeNull();
    expect(container.querySelector(place)?.textContent).toContain(gone);
    expect(document.activeElement).toBe(container.querySelector("h1"));
    await tap("Refresh");
    expect(text()).not.toContain(gone);
    expect(container.querySelector(".tray")).toBeNull();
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
