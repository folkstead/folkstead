import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MeetupDetail, MeetupFeedback } from "@folkstead/contracts/meetup";
import { NoticeContext } from "#platform/web";
import { MeetupFeedbackPanel } from "./meetup-feedback";

const id = "0e7a4c1f-6a63-4f7e-9d0e-2b1d8a3c5f10";
const meetup: MeetupDetail = {
  id, title: "Recipe exchange", description: "", location: "", meetingUrl: "", arrivalNote: "", status: "confirmed", mode: "in-person",
  startAt: "2020-06-15T17:00:00.000Z", planningZone: "UTC", durationMinutes: 60, organizerDisplayName: "Olive",
  version: 1, proposalRevision: 1, counts: { yes: 0, maybe: 0, no: 0 }, attendees: [], awaitingReplyCount: null, declineReasons: null,
  ownRsvp: { answer: "yes", participationMode: null, declineReason: null, version: 1 },
  ownAttendanceShown: true,
  canEdit: false, canReschedule: false, canConfirm: false, canCancel: false, canRsvp: false, canJoin: false, feedback: null,
};
const notice = vi.fn<(message: string) => void>();
const refresh = vi.fn<() => Promise<void>>();
const requests: { method: string | undefined; url: string; body: unknown }[] = [];
const container = document.createElement("div");
let root: ReturnType<typeof createRoot>;
let respond: () => Response;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  document.body.append(container);
  root = createRoot(container);
  requests.length = 0;
  refresh.mockResolvedValue(undefined);
  respond = () => Response.json({ id });
  vi.stubGlobal("fetch", vi.fn<typeof fetch>((input, init) => {
    requests.push({ method: init?.method, url: typeof input === "string" ? input : "", body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined });
    return Promise.resolve(respond());
  }));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

async function show(feedback: MeetupFeedback) {
  const route = createRootRoute();
  const page = createRoute({
    getParentRoute: () => route, path: "/",
    component: () => <NoticeContext.Provider value={notice}>
      <MeetupFeedbackPanel feedback={feedback} meetup={meetup} path={"/api/communities/c/meetups/" + id} refreshing={false}
        refresh={refresh} refreshError="" denyAccess={() => Promise.resolve()} />
    </NoticeContext.Provider>,
  });
  const router = createRouter({ routeTree: route.addChildren([page]), history: createMemoryHistory({ initialEntries: ["/"] }) });
  await act(async () => { root.render(<RouterProvider router={router} />); await Promise.resolve(); });
}

const text = () => container.textContent ?? "";
const button = (label: string) => [...container.querySelectorAll("button")].find((item) => item.textContent === label);
async function tap(label: string) {
  const control = button(label);
  if (!control) throw new Error("Missing button: " + label);
  await act(async () => { control.click(); await new Promise((done) => setTimeout(done, 0)); });
}
async function type(value: string) {
  const area = container.querySelector("textarea");
  if (!area) throw new Error("Missing textarea");
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(area, value);
    area.dispatchEvent(new Event("input", { bubbles: true }));
    await Promise.resolve();
  });
}

describe("organizer", () => {
  it("lists each note with its author, keeping line breaks as text", async () => {
    await show({ role: "organizer", notes: [{ authorDisplayName: "Ana", body: "Lovely.\n<b>Thanks</b>", updatedAt: "2020-06-15T19:00:00.000Z" }] });
    expect(text()).toContain("Private feedback");
    expect(text()).toContain("Only you can read feedback members send about this meetup.");
    expect(container.querySelector("h3")?.textContent).toBe("Ana");
    expect(container.querySelector(".reading-text")?.textContent).toBe("Lovely.\n<b>Thanks</b>");
    expect(container.querySelector("b")).toBeNull();
  });

  it("says when there is none", async () => {
    await show({ role: "organizer", notes: [] });
    expect(text()).toContain("No feedback yet.");
  });
});

describe("author", () => {
  it("sends a first note and confirms", async () => {
    await show({ role: "author", note: null, canWrite: true });
    expect(text()).toContain("Only Olive can read this. Your community name shows with it.");
    expect(button("Delete feedback")).toBeUndefined();
    await type("  Great time  ");
    await tap("Send feedback");
    expect(requests).toEqual([{ method: "PUT", url: "/api/communities/c/meetups/" + id + "/feedback", body: { body: "Great time", expectedVersion: 0 } }]);
    expect(notice).toHaveBeenCalledWith("Feedback sent.");
    expect(refresh).toHaveBeenCalled();
  });

  it("asks for text before sending", async () => {
    await show({ role: "author", note: null, canWrite: true });
    await tap("Send feedback");
    expect(requests).toEqual([]);
    expect(container.querySelector("[role=alert]")?.textContent).toBe("Write your feedback.");
  });

  it("edits an existing note with its version", async () => {
    await show({ role: "author", note: { body: "First", version: 2, updatedAt: "2020-06-15T19:00:00.000Z" }, canWrite: true });
    expect(container.querySelector("textarea")?.value).toBe("First");
    await type("Second");
    await tap("Save feedback");
    expect(requests[0]?.body).toEqual({ body: "Second", expectedVersion: 2 });
    expect(notice).toHaveBeenCalledWith("Feedback saved.");
  });

  it("deletes only after confirming", async () => {
    await show({ role: "author", note: { body: "First", version: 1, updatedAt: "2020-06-15T19:00:00.000Z" }, canWrite: true });
    await tap("Delete feedback");
    expect(text()).toContain("Delete your feedback? Olive won’t be able to read it anymore.");
    await tap("Keep feedback");
    expect(text()).not.toContain("Delete your feedback?");
    expect(requests).toEqual([]);
    await tap("Delete feedback");
    await tap("Yes, delete feedback");
    expect(requests[0]?.body).toEqual({ body: null, expectedVersion: 1 });
    expect(notice).toHaveBeenCalledWith("Feedback deleted.");
  });

  it("shows an unavailable notice, and the note read-only with delete, when writing is closed", async () => {
    await show({ role: "author", note: { body: "Kept note", version: 1, updatedAt: "2020-06-15T19:00:00.000Z" }, canWrite: false });
    expect(text()).toContain("Private feedback isn’t available for this meetup.");
    expect(text()).toContain("Kept note");
    expect(container.querySelector("textarea")).toBeNull();
    expect(button("Save feedback")).toBeUndefined();
    await tap("Delete feedback");
    await tap("Yes, delete feedback");
    expect(requests[0]?.body).toEqual({ body: null, expectedVersion: 1 });
  });

  it("offers a retry when the save may not have gone through", async () => {
    respond = () => Response.json({ code: "BOOM" }, { status: 500 });
    await show({ role: "author", note: null, canWrite: true });
    await type("Hello");
    await tap("Send feedback");
    expect(button("Retry feedback")).toBeDefined();
    respond = () => Response.json({ id });
    await tap("Retry feedback");
    expect(requests).toHaveLength(2);
    expect(notice).toHaveBeenCalledWith("Feedback sent.");
  });
});
