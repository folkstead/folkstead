import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import type { Community } from "@folkstead/contracts/community";
import type { MeetupDetail } from "@folkstead/contracts/meetup";
import { NoticeContext } from "#platform/web";
import { MeetupForm } from "./meetup-form";

const community: Community = {
  id: "635e6d96-edfa-417a-976d-5e7df718e19f", slug: "sunday-table", name: "Sunday Table", purpose: "", guidelines: "", theme: "clay", timeZone: "UTC", hasLogo: false, features: ["meetups"],
  membership: { displayName: "Jo", role: "member" },
};
const meetup: MeetupDetail = {
  id: "0e7a4c1f-6a63-4f7e-9d0e-2b1d8a3c5f10", title: "Recipe exchange", description: "", location: "Library", meetingUrl: "", arrivalNote: "", status: "proposed", mode: "in-person",
  startAt: "2040-06-15T17:00:00.000Z", planningZone: "UTC", durationMinutes: 60, organizerDisplayName: "Jo", viewerIsOrganizer: true,
  version: 1, proposalRevision: 1, counts: { yes: 0, maybe: 0, no: 0 }, attendees: [], awaitingReplyCount: null, declineReasons: null,
  ownRsvp: { answer: null, participationMode: null, declineReason: null, version: 0 },
  ownAttendanceShown: true,
  canEdit: true, canReschedule: true, canConfirm: false, canCancel: true, canRsvp: false, canJoin: false, feedback: null,
};
const container = document.createElement("div");
let root: ReturnType<typeof createRoot>;

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

it("starts the edit form from a suggested time without saving it", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const requests: (string | undefined)[] = [];
  vi.stubGlobal("fetch", vi.fn<typeof fetch>((_input, init) => {
    requests.push(init?.method);
    return Promise.resolve(Response.json({}, { status: 404 }));
  }));
  document.body.append(container);
  root = createRoot(container);
  const route = createRootRoute();
  const page = createRoute({
    getParentRoute: () => route, path: "/",
    component: () => <NoticeContext.Provider value={vi.fn()}>
      <MeetupForm community={community} latest={meetup} suggestedStart="2040-06-16T10:30:00.000Z" />
    </NoticeContext.Provider>,
  });
  const router = createRouter({ routeTree: route.addChildren([page]), history: createMemoryHistory({ initialEntries: ["/"] }) });
  await act(async () => { root.render(<RouterProvider router={router} />); await Promise.resolve(); });

  expect(container.querySelector<HTMLInputElement>('input[name="date"]')?.value).toBe("2040-06-16");
  expect(container.querySelector<HTMLInputElement>('input[name="time"]')?.value).toBe("10:30");
  expect(container.textContent).toContain("New replies needed");
  // The live count is a read posted to the server; nothing saves the Meetup.
  expect(requests).not.toContain("PATCH");
});
