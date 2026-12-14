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
let fetcher: ReturnType<typeof vi.fn<typeof fetch>>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
  document.body.append(container);
  root = createRoot(container);
  server.detail = meetup;
  fetcher = vi.fn<typeof fetch>((input) => Promise.resolve(
    input === "/api/session" ? Response.json({ id: "account-a", email: "a@x.com" }) : Response.json(server.detail),
  ));
  vi.stubGlobal("fetch", fetcher);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  window.localStorage.clear();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

async function show(detail: Partial<MeetupDetail> = {}, shown: Community = community) {
  const initial = { ...meetup, ...detail };
  server.detail = initial;
  const route = createRootRoute();
  const page = createRoute({
    getParentRoute: () => route, path: "/c/$slug/meetups/$meetupId",
    component: () => <NoticeContext.Provider value={notice}><MeetupDetails community={shown} initial={initial} account="a@x.com" /></NoticeContext.Provider>,
  });
  const edit = createRoute({ getParentRoute: () => route, path: "/c/$slug/meetups/$meetupId/edit", component: () => <p>Edit form</p> });
  const profile = createRoute({ getParentRoute: () => route, path: "/c/$slug/profile", component: () => <p>Profile</p> });
  const router = createRouter({ routeTree: route.addChildren([page, edit, profile]), history: createMemoryHistory({ initialEntries: ["/c/sunday-table/meetups/" + initial.id] }) });
  await act(async () => { root.render(<RouterProvider router={router} />); await Promise.resolve(); });
}

const text = () => container.textContent ?? "";
const button = (label: string) => [...container.querySelectorAll("button")].find((item) => item.textContent === label);
const reasons = () => [...container.querySelectorAll<HTMLButtonElement>(".decline-reason")];
const pressed = () => reasons().filter((item) => item.getAttribute("aria-pressed") === "true").map((item) => item.textContent);
async function tap(label: string) {
  const control = button(label);
  if (!control) throw new Error("Missing button: " + label);
  await act(async () => { control.click(); await Promise.resolve(); });
}
async function answer(value: "yes" | "maybe" | "no") {
  const radio = container.querySelector<HTMLInputElement>(`input[name=answer][value=${value}]`);
  if (!radio) throw new Error("Missing answer: " + value);
  await act(async () => { radio.click(); await Promise.resolve(); });
}
function putBody() {
  const call = fetcher.mock.calls.find(([, init]) => init?.method === "PUT");
  const body = call?.[1]?.body;
  return typeof body === "string" ? JSON.parse(body) as unknown : undefined;
}

describe("choosing a reason", () => {
  it("shows the reasons only while the answer is No", async () => {
    await show();
    expect(container.querySelector(".decline-reasons")).toBeNull();
    await answer("yes");
    expect(container.querySelector(".decline-reasons")).toBeNull();
    await answer("no");
    const group = container.querySelector(".decline-reasons");
    expect(group?.tagName).toBe("FIELDSET");
    expect(group?.querySelector("legend")?.textContent).toBe("What’s in the way? (optional)");
    expect(text()).toContain("The organizer sees how many chose each reason, never who.");
    expect(reasons().map((item) => item.textContent)).toEqual(Object.values(labels));
    expect(reasons().every((item) => item.type === "button" && item.getAttribute("aria-pressed") === "false")).toBe(true);
    expect(reasons().every((item) => item.querySelector("svg[aria-hidden=true], [aria-hidden=true]"))).toBe(true);
    await answer("maybe");
    expect(container.querySelector(".decline-reasons")).toBeNull();
  });

  it("chooses one reason, replaces it, and clears it by pressing it again", async () => {
    await show();
    await answer("no");
    await tap(labels.time);
    expect(pressed()).toEqual([labels.time]);
    await tap(labels["not-this-time"]);
    expect(pressed()).toEqual([labels["not-this-time"]]);
    await tap(labels["not-this-time"]);
    expect(pressed()).toEqual([]);
  });

  it("hides the place reason for an online Meetup", async () => {
    await show({ mode: "online", location: "", meetingUrl: "https://meet.example.test/room" });
    await answer("no");
    expect(reasons().map((item) => item.textContent)).toEqual([labels.time, labels["not-this-time"]]);
  });

  it("sends the reason with the answer", async () => {
    await show();
    await answer("no");
    await tap(labels.place);
    await tap("Save RSVP");
    expect(putBody()).toEqual({
      answer: "no", participationMode: null, declineReason: "place", proposalRevision: 1, expectedRsvpVersion: 0,
    });
  });

  it("sends No without a reason when none was chosen or it was cleared", async () => {
    await show();
    await answer("no");
    await tap(labels.time);
    await tap(labels.time);
    await tap("Save RSVP");
    expect(putBody()).toMatchObject({ answer: "no", declineReason: null });
  });

  it("drops the reason when the answer changes away from No", async () => {
    await show();
    await answer("no");
    await tap(labels.time);
    await answer("yes");
    await tap("Save RSVP");
    expect(putBody()).toMatchObject({ answer: "yes", declineReason: null });
  });

  it("starts from the member's saved reason", async () => {
    await show({ ownRsvp: { ...meetup.ownRsvp, answer: "no", declineReason: "time", version: 1 } });
    expect(pressed()).toEqual([labels.time]);
  });

  it("shows a server message for the reason beside the choices", async () => {
    await show({ mode: "hybrid", meetingUrl: "https://meet.example.test/room" });
    await answer("no");
    await tap(labels.place);
    fetcher.mockImplementation((input, init) => Promise.resolve(
      input === "/api/session" ? Response.json({ id: "account-a", email: "a@x.com" })
        : init?.method === "PUT" ? Response.json({ code: "INVALID_INPUT", fieldErrors: { declineReason: ["Online meetups have no place to change."] } }, { status: 400 })
          : Response.json(server.detail),
    ));
    await tap("Save RSVP");
    expect(container.querySelector(".decline-reasons")?.textContent).toContain("Online meetups have no place to change.");
  });
});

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

describe("attendee list line", () => {
  const visible = "Your name will appear on the attendee list.";
  const hidden = "Your name is hidden from the attendee list.";
  const privacy = () => container.querySelector("a[href='/c/sunday-table/profile#privacy']");

  it("has no sharing checkbox on the reply form", async () => {
    await show();
    await answer("yes");
    expect(container.querySelector("input[type=checkbox]")).toBeNull();
    expect(putBody()).toBeUndefined();
  });

  it("says the name appears for Yes and Maybe when the setting is on, with a link to Privacy settings", async () => {
    await show();
    expect(text()).not.toContain(visible);
    for (const value of ["yes", "maybe"] as const) {
      await answer(value);
      expect(text()).toContain(visible);
      expect(privacy()?.textContent).toBe("Change in Privacy settings");
    }
  });

  it("says the name is hidden when the setting is off", async () => {
    await show({ ownAttendanceShown: false });
    await answer("yes");
    expect(text()).toContain(hidden);
    expect(text()).not.toContain(visible);
    expect(privacy()).not.toBeNull();
  });

  it("leaves out the line, and its link to Privacy settings, while Attendee Names is off", async () => {
    await show({}, { ...community, features: ["members-directory", "meetups", "chat"] });
    await answer("yes");
    expect(text()).not.toContain(visible);
    expect(text()).not.toContain(hidden);
    expect(privacy()).toBeNull();
  });

  it("shows neither line for No", async () => {
    await show();
    await answer("no");
    expect(text()).not.toContain(visible);
    expect(text()).not.toContain(hidden);
    expect(privacy()).toBeNull();
  });
});
