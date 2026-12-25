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
  id: "635e6d96-edfa-417a-976d-5e7df718e19f", slug: "sunday-table", name: "Sunday Table", purpose: "", guidelines: "", theme: "clay", timeZone: "UTC", hasLogo: false, features: ["meetups"],
  membership: { displayName: "Sam", role: "member" },
};
const meetup: MeetupDetail = {
  id: "0e7a4c1f-6a63-4f7e-9d0e-2b1d8a3c5f10", title: "Recipe exchange", description: "", location: "Library", meetingUrl: "", arrivalNote: "", status: "proposed", mode: "in-person",
  startAt: "2040-06-15T17:00:00.000Z", planningZone: "UTC", durationMinutes: 60, organizerDisplayName: "Jo",
  version: 1, proposalRevision: 1, counts: { yes: 0, maybe: 0, no: 0 }, attendees: [], awaitingReplyCount: null, declineReasons: null,
  ownRsvp: { answer: null, participationMode: null, declineReason: null, version: 0 },
  ownAttendanceShown: true,
  canEdit: false, canReschedule: false, canConfirm: false, canCancel: false, canRsvp: true, canJoin: false, feedback: null,
  timeSuggestions: { role: "member", suggestion: null, version: 0, canWrite: true },
};
const server = { detail: meetup, hung: false };
const requests: { method: string | undefined; url: string; body: unknown }[] = [];
const container = document.createElement("div");
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
  Element.prototype.scrollIntoView = vi.fn();
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.open = true; };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) { this.open = false; };
  document.body.append(container);
  root = createRoot(container);
  requests.length = 0;
  server.hung = false;
  vi.stubGlobal("fetch", vi.fn<typeof fetch>((input, init) => {
    const url = typeof input === "string" ? input : "";
    if (init?.method && init.method !== "GET") {
      requests.push({ method: init.method, url, body: typeof init.body === "string" ? JSON.parse(init.body) : undefined });
      return Promise.resolve(Response.json({ id: meetup.id }));
    }
    if (server.hung && url !== "/api/session") return new Promise<Response>(() => undefined);
    return Promise.resolve(url === "/api/session" ? Response.json({ id: "account-a", email: "a@x.com" }) : Response.json(server.detail));
  }));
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
    component: () => <NoticeContext.Provider value={vi.fn()}><MeetupDetails community={community} initial={initial} account="a@x.com" /></NoticeContext.Provider>,
  });
  const edit = createRoute({ getParentRoute: () => route, path: "/c/$slug/meetups/$meetupId/edit", component: () => <p>Edit form</p> });
  const router = createRouter({ routeTree: route.addChildren([page, edit]), history: createMemoryHistory({ initialEntries: ["/c/sunday-table/meetups/" + initial.id] }) });
  await act(async () => { root.render(<RouterProvider router={router} />); await Promise.resolve(); });
}

const text = () => container.textContent ?? "";
const button = (label: string) => [...container.querySelectorAll("button")].find((item) => item.textContent === label);
async function tap(label: string) {
  const control = button(label);
  if (!control) throw new Error("Missing button: " + label);
  await act(async () => { control.click(); await new Promise((done) => setTimeout(done, 0)); });
}
async function refocus() {
  await act(async () => { window.dispatchEvent(new Event("focus")); await new Promise((done) => setTimeout(done, 0)); });
}
async function fill(name: string, value: string) {
  const input = container.querySelector<HTMLInputElement>(`input[name="${name}"]`);
  if (!input) throw new Error("Missing input: " + name);
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await Promise.resolve();
  });
}

describe("member", () => {
  it("offers a time with or without a reply, and changes the prompt for a time reason", async () => {
    await show();
    expect(text()).toContain("You can offer a time with or without a reply.");
    expect(button("Suggest another time")).toBeDefined();
    act(() => root.unmount());
    root = createRoot(container);
    await show({ ownRsvp: { answer: "no", participationMode: null, declineReason: "time", version: 1 } });
    expect(text()).toContain("Offer a time that works for you.");
  });

  it("lets a Maybe say the time doesn’t work without saving anything", async () => {
    await show({ ownRsvp: { answer: "maybe", participationMode: "in-person", declineReason: null, version: 1 } });
    await tap("The time doesn’t work");
    expect(text()).toContain("Offer a time that works for you.");
    expect(text()).toContain("This won’t save a reason with your Maybe.");
    expect(requests).toEqual([]);
  });

  it("says who sees it before sending only the date and start", async () => {
    await show();
    await tap("Suggest another time");
    expect(text()).toContain("Only the organizer sees your suggestion.");
    expect(text()).toContain("Jo will see your name (Sam), the date and the start time. Your reply and reason stay separate.");
    expect(text()).toContain("In a small group, Jo may be able to guess your answer from the reply and reason totals.");
    await tap("Send suggestion");
    expect(requests).toEqual([]);
    expect(text()).toContain("Enter a date.");
    await fill("date", "2040-06-16");
    await fill("time", "10:00");
    await tap("Send suggestion");
    expect(requests).toEqual([{ method: "PUT", url: `/api/communities/${community.id}/meetups/${meetup.id}/time-suggestion`, body: {
      action: "suggest", localStart: "2040-06-16T10:00", utcOffsetMinutes: 0, proposalRevision: 1, expectedVersion: 0, consent: true,
    } }]);
  });

  it("withdraws only after confirming, also when blocked", async () => {
    await show({ timeSuggestions: { role: "member", suggestion: { startAt: "2040-06-16T10:00:00.000Z" }, version: 2, canWrite: false } });
    expect(text()).toContain("You can’t share a suggestion with this organizer right now.");
    expect(button("Edit suggestion")).toBeUndefined();
    await tap("Withdraw suggestion");
    expect(requests).toEqual([]);
    const confirm = [...document.querySelectorAll("button")].filter((item) => item.textContent === "Withdraw suggestion").at(-1);
    await act(async () => { confirm?.click(); await new Promise((done) => setTimeout(done, 0)); });
    expect(requests.map(({ body }) => body)).toEqual([{ action: "withdraw", proposalRevision: 1, expectedVersion: 2 }]);
  });

  it("puts the Maybe toggle in Your Reply, after the saved answer", async () => {
    await show({ ownRsvp: { answer: "maybe", participationMode: "in-person", declineReason: null, version: 1 } });
    expect([...container.querySelectorAll(".reply button")].map((item) => item.textContent)).toEqual(["Change", "The time doesn’t work"]);
    await tap("The time doesn’t work");
    expect(button("The time doesn’t work")?.getAttribute("aria-pressed")).toBe("true");
  });

  it("names the section after its heading", async () => {
    await show();
    expect(container.querySelector('section[aria-label="Another Time"] h2')?.textContent).toBe("Another Time");
    act(() => root.unmount());
    root = createRoot(container);
    await show({ timeSuggestions: { role: "member", suggestion: { startAt: "2040-06-16T10:00:00.000Z" }, version: 1, canWrite: true } });
    expect(container.querySelector('section[aria-label="Your Suggestion"] h2')?.textContent).toBe("Your Suggestion");
  });

  it("focuses the step’s title on opening it, and the button again on the way back", async () => {
    await show();
    await tap("Suggest another time");
    expect(document.activeElement?.textContent).toBe("Suggest Another Time");
    expect(document.activeElement?.tagName).toBe("H1");
    await tap("Cancel");
    expect(document.activeElement).toBe(button("Suggest another time"));
  });

  it("focuses the page title while a refresh holds the suggest button on the way back", async () => {
    await show();
    await tap("Suggest another time");
    server.hung = true;
    await refocus();
    await tap("Cancel");
    expect(button("Suggest another time")?.disabled).toBe(true);
    expect(document.activeElement).toBe(container.querySelector("h1"));
  });

  it("drops the time reason once the member leaves Maybe", async () => {
    const maybe = { answer: "maybe" as const, participationMode: "in-person" as const, declineReason: null, version: 1 };
    await show({ ownRsvp: maybe });
    await tap("The time doesn’t work");
    server.detail = { ...meetup, ownRsvp: { ...maybe, answer: "yes", version: 2 } };
    await refocus();
    expect(button("The time doesn’t work")).toBeUndefined();
    server.detail = { ...meetup, ownRsvp: { ...maybe, version: 3 } };
    await refocus();
    expect(button("The time doesn’t work")?.getAttribute("aria-pressed")).toBe("false");
  });

  it.each([
    ["suggestions end", null],
    ["the button is gone", { role: "member" as const, suggestion: null, version: 1, canWrite: false }],
  ])("focuses the page title when %s on the way back", async (_name, timeSuggestions) => {
    await show();
    await tap("Suggest another time");
    await fill("date", "2040-06-16");
    await fill("time", "10:00");
    server.detail = { ...meetup, timeSuggestions };
    await tap("Send suggestion");
    expect(document.activeElement).toBe(container.querySelector("h1"));
    expect(document.activeElement?.textContent).toBe(meetup.title);
  });

  it("focuses the page title after withdrawing while blocked", async () => {
    await show({ timeSuggestions: { role: "member", suggestion: { startAt: "2040-06-16T10:00:00.000Z" }, version: 2, canWrite: false } });
    await tap("Withdraw suggestion");
    server.detail = { ...meetup, timeSuggestions: { role: "member", suggestion: null, version: 3, canWrite: false } };
    const confirm = [...document.querySelectorAll("button")].filter((item) => item.textContent === "Withdraw suggestion").at(-1);
    await act(async () => { confirm?.click(); await new Promise((done) => setTimeout(done, 0)); });
    expect(document.activeElement).toBe(container.querySelector("h1"));
  });

  it("keeps the later of a repeated hour when a suggestion is edited", async () => {
    await show({ planningZone: "America/New_York", timeSuggestions: { role: "member", suggestion: { startAt: "2040-11-04T06:30:00.000Z" }, version: 1, canWrite: true } });
    await tap("Edit suggestion");
    await tap("Replace suggestion");
    expect(requests.map(({ body }) => body)).toEqual([
      { action: "suggest", localStart: "2040-11-04T01:30", utcOffsetMinutes: -300, proposalRevision: 1, expectedVersion: 1, consent: true },
    ]);
  });

  it("shows nothing when the Meetup takes no suggestions", async () => {
    await show({ timeSuggestions: null });
    expect(text()).not.toContain("Suggest another time");
  });
});

describe("organizer", () => {
  const organizer = { viewerIsOrganizer: true as const, canRsvp: false, canEdit: true, canReschedule: true };

  it("names each sender with their time and opens the edit form with it", async () => {
    await show({ ...organizer, timeSuggestions: { role: "organizer", suggestions: [{ authorDisplayName: "Sam Rivera", startAt: "2040-06-16T10:00:00.000Z" }] } });
    expect(text()).toContain("Time Suggestions");
    expect(container.querySelector(".time-suggestions h3")?.textContent).toBe("Sam Rivera");
    const change = [...container.querySelectorAll(".time-suggestions a")].find((item) => item.textContent === "Change the time");
    expect(change?.getAttribute("href")).toBe("/c/sunday-table/meetups/" + meetup.id + "/edit?start=2040-06-16T10%3A00%3A00.000Z");
  });

  it("says when there are none", async () => {
    await show({ ...organizer, timeSuggestions: { role: "organizer", suggestions: [] } });
    expect(text()).toContain("No suggestions yet.");
  });
});
