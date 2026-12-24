import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Community } from "@folkstead/contracts/community";
import { meetupDetailSchema } from "@folkstead/contracts/meetup";
import type { MeetupDetail } from "@folkstead/contracts/meetup";
import { CommunityLiveProvider, NoticeContext } from "#platform/web";
import { MeetupDetails } from "./meetup-details";
import { EditMeetup } from "./meetup-form";

class FakeStream extends EventTarget {
  constructor() {
    super();
    stream = this.dispatchEvent.bind(this);
  }
  close() {}
}

const community: Community = {
  id: "635e6d96-edfa-417a-976d-5e7df718e19f", slug: "sunday-table", name: "Sunday Table", purpose: "", guidelines: "", theme: "clay", timeZone: "UTC", hasLogo: false,
  features: ["members-directory", "meetups", "meetup-feedback", "attendee-names"], membership: { displayName: "North", role: "member" },
};
const meetup: MeetupDetail = {
  id: "0e7a4c1f-6a63-4f7e-9d0e-2b1d8a3c5f10", title: "Recipe exchange", description: "", location: "Library", meetingUrl: "", arrivalNote: "", status: "proposed", mode: "in-person",
  startAt: "2040-06-15T17:00:00.000Z", planningZone: "UTC", durationMinutes: 60, organizerDisplayName: "Olive",
  version: 1, proposalRevision: 1, counts: { yes: 0, maybe: 0, no: 0 }, attendees: [], awaitingReplyCount: null, declineReasons: null,
  ownRsvp: { answer: null, participationMode: null, declineReason: null, version: 0 },
  ownAttendanceShown: true,
  canEdit: false, canReschedule: false, canConfirm: false, canCancel: false, canRsvp: true, canJoin: false, feedback: null,
};
const message = "This meetup was updated.";
const container = document.createElement("div");
let root: ReturnType<typeof createRoot>;
let stream: ((event: Event) => boolean) | undefined;
let server: MeetupDetail;
let reads: number;
let saving: Promise<void> | undefined;
let lost: boolean;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("EventSource", FakeStream);
  vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
  vi.spyOn(Math, "random").mockReturnValue(0);
  document.body.append(container);
  root = createRoot(container);
  server = meetup;
  reads = 0;
  saving = undefined;
  lost = false;
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, init) => {
    if (init?.method === "PUT") {
      await saving;
      if (lost) throw new TypeError("Failed to fetch");
      return Response.json({ id: meetup.id });
    }
    if (input === "/api/session") return Response.json({ id: "account-a", email: "a@x.com" });
    if (typeof input === "string" && input.endsWith("/meetups/" + meetup.id)) reads += 1;
    return Response.json(server);
  }));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function show(Page: () => JSX.Element) {
  const route = createRootRoute();
  const page = createRoute({
    getParentRoute: () => route, path: "/c/$slug/meetups/$meetupId",
    component: () => <NoticeContext.Provider value={() => undefined}><CommunityLiveProvider communityId={community.id}><Page /></CommunityLiveProvider></NoticeContext.Provider>,
  });
  const router = createRouter({ routeTree: route.addChildren([page]), history: createMemoryHistory({ initialEntries: ["/c/sunday-table/meetups/" + meetup.id] }) });
  await act(async () => { root.render(<RouterProvider router={router} />); await Promise.resolve(); });
}
const showDetails = (detail: MeetupDetail = meetup) => {
  server = detail;
  // Parsed as the route's loader does, so an unchanged read compares equal.
  const initial = meetupDetailSchema.parse(detail);
  return show(() => <MeetupDetails community={community} initial={initial} account="a@x.com" />);
};

/** The server's Meetup changes and the stream says so; waits until the page has settled and read it. */
async function change(overrides: Partial<MeetupDetail>) {
  server = { ...server, ...overrides };
  await act(async () => {
    stream?.(new MessageEvent("wakeup", { data: '{"topic":"meetups"}' }));
    await new Promise((resolve) => setTimeout(resolve, 320));
  });
}

const text = () => container.textContent ?? "";
const button = (label: string) => [...container.querySelectorAll("button")].find((item) => (item.getAttribute("aria-label") ?? item.textContent) === label);
async function press(control: HTMLElement | null | undefined) {
  if (!control) throw new Error("Missing control");
  await act(async () => { control.click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
}
async function type(selector: string, value: string) {
  const field = container.querySelector(selector);
  if (!field) throw new Error("Missing field " + selector);
  const prototype = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
    await Promise.resolve();
  });
}
const valueOf = (selector: string) => {
  const field = container.querySelector(selector);
  return field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement ? field.value : undefined;
};

describe("Meetup details", () => {
  it("follows along in place while nothing is unsaved, without marking the page busy", async () => {
    await showDetails();
    await change({ title: "Recipe swap", status: "confirmed", version: 2 });
    expect(text()).toContain("Recipe swap");
    expect(text()).not.toContain(message);
    expect(button("Refresh")?.getAttribute("aria-busy")).not.toBe("true");
  });

  it("offers a waiting update on the time suggestion step, keeping the draft", async () => {
    await showDetails({ ...meetup, timeSuggestions: { role: "member", suggestion: null, version: 0, canWrite: true } });
    await press(button("Suggest another time"));
    await type('input[name="date"]', "2040-06-16");
    await change({ durationMinutes: 90, proposalRevision: 2, version: 2 });
    expect(text()).toContain(message);
    await press(button("Refresh to see the update"));
    expect(text()).toContain("The meetup will still last 90 minutes.");
    expect(valueOf('input[name="date"]')).toBe("2040-06-16");
    expect(document.activeElement).toBe(container.querySelector("h1"));
  });

  it("holds an update back while a reply is uncertain, and shows it when asked", async () => {
    lost = true;
    await showDetails();
    await press(button("Maybe"));
    await change({ title: "Recipe swap", version: 2 });
    expect(text()).toContain("Your reply may not have been saved.");
    expect(text()).toContain("Recipe exchange");
    expect(text()).toContain(message);
    await press(button("Refresh to see the update"));
    expect(text()).toContain("Recipe swap");
    expect(text()).not.toContain(message);
    expect(text()).toContain("Your reply may not have been saved.");
    expect(document.activeElement).toBe(button("Refresh"));
  });

  it("drops a read that began before a reply, so it cannot bring the old answer back", async () => {
    await showDetails();
    const older = Promise.withResolvers<Response>();
    vi.mocked(fetch).mockReturnValueOnce(older.promise);
    act(() => { window.dispatchEvent(new Event("focus")); });
    const answered = { ...server, ownRsvp: { ...meetup.ownRsvp, answer: "yes" as const, participationMode: "in-person" as const, version: 1 } };
    server = answered;
    await press(button("Yes"));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
    expect(text()).toContain("You’re going");
    await act(async () => { older.resolve(Response.json(meetup)); await new Promise((resolve) => setTimeout(resolve, 20)); });
    expect(text()).toContain("You’re going");
    expect(button("Refresh")?.getAttribute("aria-busy")).not.toBe("true");
  });

  it("keeps a feedback draft, and stops offering the update once the Meetup is back as shown", async () => {
    const started: MeetupDetail = { ...meetup, status: "confirmed", startAt: "2020-06-15T17:00:00.000Z", canRsvp: false, feedback: { role: "author", note: null, canWrite: true } };
    await showDetails(started);
    await type('textarea[name="body"]', "Lovely evening");
    await change({ counts: { yes: 1, maybe: 0, no: 0 } });
    expect(valueOf('textarea[name="body"]')).toBe("Lovely evening");
    expect(text()).toContain(message);
    await change({ counts: started.counts });
    expect(text()).not.toContain(message);
    expect(valueOf('textarea[name="body"]')).toBe("Lovely evening");
  });

  it("does not announce the member's own save, and reads what arrived meanwhile after it", async () => {
    let finish = () => undefined as void;
    saving = new Promise((resolve) => { finish = resolve; });
    await showDetails();
    await press(button("Yes"));
    const before = reads;
    await change({ ownRsvp: { ...meetup.ownRsvp, answer: "yes", participationMode: "in-person", version: 1 }, counts: { yes: 1, maybe: 0, no: 0 } });
    expect(reads).toBe(before);
    await act(async () => { finish(); await new Promise((resolve) => setTimeout(resolve, 20)); });
    expect(reads).toBeGreaterThan(before);
    expect(text()).not.toContain(message);
    expect(text()).toContain("You’re going");
  });

  it("keeps the page as it is when the update cannot be read", async () => {
    await showDetails();
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(() => Promise.resolve(Response.json({}, { status: 503 }))));
    await change({});
    expect(text()).toContain("Recipe exchange");
    expect(container.querySelector(".meetup-page-error")?.textContent ?? "").toBe("");
  });
});

describe("Edit Meetup", () => {
  const editable: MeetupDetail = { ...meetup, canEdit: true, canReschedule: true };

  it("never replaces the form, and announces only a change to the Meetup itself", async () => {
    server = editable;
    await show(() => <EditMeetup community={community} initial={editable} />);
    await type('input[name="title"]', "My new title");
    await change({ counts: { yes: 3, maybe: 0, no: 0 } });
    expect(text()).not.toContain(message);
    await change({ title: "Someone else’s title", version: 2 });
    expect(text()).toContain(message);
    expect(valueOf('input[name="title"]')).toBe("My new title");
    await press(button("Refresh to see the update"));
    expect(text()).not.toContain(message);
    expect(valueOf('input[name="title"]')).toBe("My new title");
  });
});
