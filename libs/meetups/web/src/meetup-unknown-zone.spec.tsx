import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { act } from "react";
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Community } from "@folkstead/contracts/community";
import type { MeetupDetail } from "@folkstead/contracts/meetup";
import { NoticeContext } from "#platform/web";
import type * as Platform from "#platform/web";

vi.mock("#platform/web", async (importOriginal) => {
  const original = await importOriginal<typeof Platform>();
  return {
    ...original, localZone: () => "America/Los_Angeles",
    urls: { ...original.urls, share: (path: string) => "https://folkstead.app" + path, api: (path: string) => path },
  };
});

import { BallotForm } from "./ballot-form";
import { MeetupDetails } from "./meetup-details";
import { MeetupForm } from "./meetup-form";

const unknown = "America/Coyhaique";
const community: Community = {
  id: "635e6d96-edfa-417a-976d-5e7df718e19f", slug: "sunday-table", name: "Sunday Table", purpose: "", guidelines: "", theme: "clay", timeZone: "UTC", hasLogo: false, features: ["meetups"],
  membership: { displayName: "Sam", role: "member" },
};
const meetup: MeetupDetail = {
  id: "0e7a4c1f-6a63-4f7e-9d0e-2b1d8a3c5f10", title: "Recipe exchange", description: "Bring a dish.", location: "Library", meetingUrl: "", arrivalNote: "", status: "proposed", mode: "in-person",
  startAt: "2040-06-15T17:00:00.000Z", planningZone: "UTC", durationMinutes: 90, organizerDisplayName: "Jo",
  version: 1, proposalRevision: 1, counts: { yes: 0, maybe: 0, no: 0 }, attendees: [], awaitingReplyCount: null, declineReasons: null,
  ownRsvp: { answer: null, participationMode: null, declineReason: null, version: 0 },
  ownAttendanceShown: true,
  canEdit: false, canReschedule: false, canConfirm: false, canCancel: false, canRsvp: true, canJoin: false, feedback: null,
  timeSuggestions: { role: "member", suggestion: null, version: 0, canWrite: true },
};
const requests: { method: string; url: string; body: unknown }[] = [];
const container = document.createElement("div");
let root: ReturnType<typeof createRoot>;
let detail = meetup;

/** Stands in for an older browser, which has no rules for a newer zone. */
function removeZone(zone: string) {
  const Native = Intl.DateTimeFormat;
  vi.spyOn(Intl, "DateTimeFormat").mockImplementation(function format(locale, options) {
    if (options?.timeZone === zone) throw new RangeError("Invalid time zone");
    return new Native(locale, options);
  });
}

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
  vi.stubGlobal("fetch", vi.fn<typeof fetch>((input, init) => {
    const url = typeof input === "string" ? input : "";
    if (init?.method && init.method !== "GET") {
      requests.push({ method: init.method, url, body: typeof init.body === "string" ? JSON.parse(init.body) : undefined });
      return Promise.resolve(Response.json({ id: meetup.id }));
    }
    if (url === "/api/session") return Promise.resolve(Response.json({ id: "account-a", email: "a@x.com" }));
    return Promise.resolve(url.endsWith(meetup.id) ? Response.json(detail) : Response.json({}, { status: 404 }));
  }));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  window.localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function render(page: ReactNode) {
  const route = createRootRoute();
  const home = createRoute({ getParentRoute: () => route, path: "/", component: () => <NoticeContext.Provider value={vi.fn()}>{page}</NoticeContext.Provider> });
  const router = createRouter({ routeTree: route.addChildren([home]), history: createMemoryHistory({ initialEntries: ["/"] }) });
  await act(async () => { root.render(<RouterProvider router={router} />); await Promise.resolve(); });
}

const text = () => (container.textContent ?? "").replace(/[\u202f\u2009]/g, " ");
const value = (name: string) => container.querySelector<HTMLInputElement>(`[name="${name}"]`)?.value;
const zoneRow = () => [...container.querySelectorAll("button")].find((item) => item.textContent?.startsWith("Time zone"));
async function tap(label: string) {
  const control = [...container.querySelectorAll("button")].find((item) => item.textContent === label);
  if (!control) throw new Error("Missing button: " + label);
  await act(async () => { control.click(); await new Promise((done) => setTimeout(done, 0)); });
}
async function fill(name: string, entry: string) {
  const input = container.querySelector<HTMLInputElement>(`input[name="${name}"]`);
  if (!input) throw new Error("Missing input: " + name);
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, entry);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await Promise.resolve();
  });
}

/** What was sent to save a Meetup, leaving out the reads that are posted. */
const saved = () => requests.filter(({ url }) => url.endsWith("/meetups")).map(({ body }) => body);

async function choose(city: string) {
  await act(async () => { zoneRow()?.click(); await Promise.resolve(); });
  const place = [...document.querySelectorAll<HTMLButtonElement>("dialog .sheet-rows button")].find((item) => item.textContent?.startsWith(city));
  if (!place) throw new Error("Missing zone: " + city);
  await act(async () => { place.click(); await Promise.resolve(); });
}

const chooseAnother = "This browser can’t work out times in Coyhaique. Choose another time zone, then enter the date and start time.";
const source: MeetupDetail = { ...meetup, status: "confirmed", startAt: "2020-06-15T17:00:00.000Z", viewerIsOrganizer: true };

describe("a new Meetup or ballot", () => {
  it("opens and asks for another zone when the community’s is unknown", async () => {
    removeZone(unknown);
    await render(<MeetupForm community={{ ...community, timeZone: unknown }} />);
    expect(text()).toContain(chooseAnother);
    expect(zoneRow()?.hasAttribute("data-invalid")).toBe(true);
    await fill("title", "Potluck");
    await fill("location", "Hall");
    await fill("date", "2040-06-16");
    await fill("time", "10:00");
    await tap("Propose meetup");
    expect(requests).toEqual([]);
    expect(text()).not.toContain("The start time stays the same.");
  });

  it("opens Meet Again without guessing a date when the Meetup’s zone is unknown", async () => {
    removeZone(unknown);
    const finished = { ...source, planningZone: unknown };
    vi.useFakeTimers({ toFake: ["Date"], now: Date.parse("2020-06-16T00:00:00.000Z") });
    await render(<MeetupForm community={community} source={finished} />);
    vi.useRealTimers();
    expect(text()).toContain(chooseAnother);
    expect(zoneRow()?.textContent).toContain("Coyhaique");
    expect(value("title")).toBe("Recipe exchange");
    expect(value("description")).toBe("Bring a dish.");
    expect(value("date")).toBe("");
    expect(value("time")).toBe("");
    expect(requests).toEqual([]);
    expect(finished).toEqual({ ...source, planningZone: unknown });
  });

  it("copies a known zone’s time for Meet Again when only the community’s zone is unknown", async () => {
    removeZone(unknown);
    vi.useFakeTimers({ toFake: ["Date"], now: Date.parse("2020-06-16T00:00:00.000Z") });
    await render(<MeetupForm community={{ ...community, timeZone: unknown }} source={source} />);
    vi.useRealTimers();
    expect(value("date")).toBe("2020-06-22");
    expect(value("time")).toBe("17:00");
    expect(text()).not.toContain("can’t work out times");
  });

  it("asks for another zone on a ballot when the community’s is unknown", async () => {
    removeZone(unknown);
    await render(<BallotForm community={{ ...community, timeZone: unknown }} />);
    const problem = "This browser can’t work out times in Coyhaique. Choose another time zone, then enter the times.";
    expect(text()).toContain(problem);
    await tap("Share times");
    expect(requests).toEqual([]);
    expect(text()).toContain(problem);
    expect(text()).not.toContain("Enter a valid IANA time zone");
  });
});

describe("a problem with the zone", () => {
  it.each([
    ["ballot", <BallotForm community={{ ...community, timeZone: unknown }} />, "Share times"],
    ["new Meetup", <MeetupForm community={{ ...community, timeZone: unknown }} />, "Propose meetup"],
  ])("takes focus on submit of a %s, and is gone once a known zone is chosen", async (_name, form, save) => {
    removeZone(unknown);
    await render(form);
    await fill("title", "Potluck");
    if (save === "Propose meetup") {
      // The date and start come before the zone, so they are filled for the zone to be the first problem.
      await fill("location", "Hall");
      await fill("date", "2040-01-16");
      await fill("time", "10:00");
    }
    await tap(save);
    expect(document.activeElement).toBe(zoneRow());
    await choose("Paris");
    expect(zoneRow()?.hasAttribute("data-invalid")).toBe(false);
    expect(text()).not.toContain("Enter a valid IANA time zone");
    expect(text()).not.toContain("Choose another time zone");
  });
});

describe("a zone this browser knows under another name", () => {
  const renamed = { ...community, timeZone: "Europe/Kyiv" };

  it("starts a new Meetup in the name the browser knows, with nothing to choose", async () => {
    removeZone("Europe/Kyiv");
    await render(<MeetupForm community={renamed} />);
    expect(text()).not.toContain("can’t work out times");
    await fill("title", "Potluck");
    await fill("location", "Hall");
    await fill("date", "2040-01-16");
    await fill("time", "10:00");
    await tap("Propose meetup");
    expect(saved()).toEqual([expect.objectContaining({ planningZone: "Europe/Kiev", utcOffsetMinutes: 120 })]);
  });

  it("fills in Meet Again’s date", async () => {
    removeZone("Europe/Kyiv");
    vi.useFakeTimers({ toFake: ["Date"], now: Date.parse("2020-06-16T00:00:00.000Z") });
    await render(<MeetupForm community={renamed} source={{ ...source, planningZone: "Europe/Kyiv" }} />);
    vi.useRealTimers();
    expect(value("date")).toBe("2020-06-22");
    expect(value("time")).toBe("20:00");
    expect(text()).not.toContain("can’t work out times");
  });

  it("starts a ballot without a problem", async () => {
    removeZone("Europe/Kyiv");
    await render(<BallotForm community={renamed} />);
    expect(text()).not.toContain("can’t work out times");
    expect(zoneRow()?.hasAttribute("data-invalid")).toBe(false);
  });

  it("keeps a spelling the browser knows exactly as saved", async () => {
    await render(<MeetupForm community={{ ...community, timeZone: "Asia/Calcutta" }} />);
    await fill("title", "Potluck");
    await fill("location", "Hall");
    await fill("date", "2040-01-16");
    await fill("time", "10:00");
    await tap("Propose meetup");
    expect(saved()).toEqual([expect.objectContaining({ planningZone: "Asia/Calcutta" })]);
  });
});

it("starts Meet Again in the community’s zone once a week later has passed, even when the Meetup’s zone is unknown", async () => {
  removeZone(unknown);
  await render(<MeetupForm community={community} source={{ ...source, planningZone: unknown }} />);
  expect(zoneRow()?.textContent).toContain("UTC");
  expect(value("date")).toBe("");
  expect(text()).not.toContain("can’t work out times");
});

describe("Suggest Another Time", () => {
  async function open(changes: Partial<MeetupDetail>, button = "Suggest another time") {
    detail = { ...meetup, ...changes };
    await render(<MeetupDetails community={{ ...community, ...(changes.planningZone ? {} : { timeZone: unknown }) }} initial={detail} account="a@x.com" />);
    await tap(button);
  }

  it("takes the time in the device’s zone, and says so, when the Meetup’s zone is unknown", async () => {
    removeZone(unknown);
    await open({ planningZone: unknown });
    expect(text()).toContain("Now planned for Fri, Jun 15, 2040, 10:00 – 11:30 AM");
    expect(text()).toContain("This browser can’t work out times in Coyhaique. These times are in Los Angeles time.");
    await fill("date", "2040-06-16");
    await fill("time", "10:00");
    await tap("Send suggestion");
    expect(requests.map(({ body }) => body)).toEqual([{
      action: "suggest", localStart: "2040-06-16T10:00", utcOffsetMinutes: -420, timeZone: "America/Los_Angeles",
      proposalRevision: 1, expectedVersion: 0, consent: true,
    }]);
  });

  it("fills an existing suggestion with its own time in the device’s zone", async () => {
    removeZone(unknown);
    await open({ planningZone: unknown, timeSuggestions: { role: "member", suggestion: { startAt: "2040-11-04T09:30:00.000Z" }, version: 1, canWrite: true } }, "Edit suggestion");
    expect(value("date")).toBe("2040-11-04");
    expect(value("time")).toBe("01:30");
    // The later of the repeated hour.
    expect(value("utcOffsetMinutes")).toBe("-480");
  });

  it("sends the same request as before when only the community’s zone is unknown", async () => {
    removeZone(unknown);
    await open({});
    await fill("date", "2040-06-16");
    await fill("time", "10:00");
    await tap("Send suggestion");
    expect(requests.map(({ body }) => body)).toEqual([{
      action: "suggest", localStart: "2040-06-16T10:00", utcOffsetMinutes: 0, proposalRevision: 1, expectedVersion: 0, consent: true,
    }]);
    expect(text()).not.toContain("can’t work out times");
  });
});
