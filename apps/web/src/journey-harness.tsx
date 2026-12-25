import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, vi } from "vitest";
import type { ResolvedArea } from "@folkstead/contracts/areas";
import { communitySchema } from "@folkstead/contracts/community";
import type { MeetupChangeNotice, MeetupDetail, MeetupListSummary } from "@folkstead/contracts/meetup";
import type { CommunityActivityItem } from "#communities/contracts";
import { router } from "./router";
import { CommunityFrame } from "./routes/community-frame";
import { CommunityHomePage } from "./routes/community-home";

/*
 * Shared setup for the journey specs beside each feature. Importing this module mocks the auth client library and the
 * changelog chunk, and mounts a fresh React root for every test. It also holds the fixtures and helpers that more than
 * one feature's spec uses.
 */

const { signup, verification, signOutRequest } = vi.hoisted(() => ({
  signup: vi.fn<() => Promise<{ error: null }>>(),
  verification: vi.fn<() => Promise<{ error: { code: string } | null }>>(),
  signOutRequest: vi.fn<() => Promise<{ error: { code: string } | null }>>(),
}));

const { changelogImport } = vi.hoisted(() => ({ changelogImport: { fail: true } }));

vi.mock("virtual:folkstead-changelog", () => {
  if (changelogImport.fail) throw new Error("The changelog chunk did not load.");
  return {
    default: [
      { version: "0.1.0", date: "2025-02-03", changes: ["fix: second", "feat: first"], prNumber: 7 },
      { version: "0.0.0", date: "2025-01-01", changes: ["Initial commit"], commitSha: "ad6d0133ef63235e1efee10df3711623ef905676" },
    ],
  };
});

vi.mock("better-auth/client", () => ({
  createAuthClient: () => ({ signUp: { email: signup }, sendVerificationEmail: verification, signOut: signOutRequest }),
}));

export const container = document.createElement("div");

const originalScrollIntoView = Object.getOwnPropertyDescriptor(Element.prototype, "scrollIntoView");

export let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  if (originalScrollIntoView) Object.defineProperty(Element.prototype, "scrollIntoView", originalScrollIntoView);
  else Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  act(() => root.unmount());
  container.remove();
  vi.resetAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

export async function visit(path: string) {
  const app = createRouter({ ...router.options, history: createMemoryHistory({ initialEntries: [path] }) });
  await interact(() => root.render(<RouterProvider router={app} />));
  return app;
}

/**
 * Opens a community inside the frame with a test list of areas, so a spec can turn an area off before it has a real switch.
 * Home is real; every other page under the community is a placeholder. `overrides` changes the community, such as its role.
 */
export async function visitAreas(areas: readonly ResolvedArea[], path: string, overrides: Record<string, unknown> = {}) {
  const community = communitySchema.parse({ ...first, ...overrides });
  const rootRoute = createRootRoute();
  const frame = createRoute({ getParentRoute: () => rootRoute, path: "/c/$slug", component: () => <CommunityFrame key={community.id} community={community} areas={areas} /> });
  const homePage = createRoute({ getParentRoute: () => frame, path: "/home", component: () => <CommunityHomePage community={community} accountId="north" areas={areas} /> });
  const otherPage = createRoute({ getParentRoute: () => frame, path: "/$page", component: () => <p>A page</p> });
  const app = createRouter({ routeTree: rootRoute.addChildren([frame.addChildren([homePage, otherPage])]), history: createMemoryHistory({ initialEntries: [path] }) });
  await interact(() => root.render(<RouterProvider router={app} />));
  return app;
}

export function interact(action: () => void) {
  return act(() => {
    action();
    return Promise.resolve();
  });
}

export function element<T extends Element>(selector: string, type: { new (): T }) {
  const found = container.querySelector(selector);
  if (found instanceof type) return found;
  throw new Error("Missing element: " + selector);
}

export function write(selector: string, value: string) {
  const input = container.querySelector(selector);
  if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) throw new Error("Missing field: " + selector);
  const prototype = input instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

/** Fills a Meetup form's date and its start time from one wall time. */
export function writeStart(localStart: string) {
  const [date = "", time = ""] = localStart.split("T");
  write("[name=date]", date);
  write("[name=time]", time);
}

export function startValue() {
  return element("[name=date]", HTMLInputElement).value + "T" + element("[name=time]", HTMLInputElement).value;
}

/** Chooses a time zone by its city in a Meetup form's sheet. */
export async function chooseZone(city: string) {
  await interact(() => Array.from(container.querySelectorAll("button")).find((row) => row.textContent?.startsWith("Time zone"))?.click());
  await interact(() => {
    Array.from(container.querySelectorAll("dialog .sheet-rows button")).find((row) => row.textContent?.startsWith(city + " "))
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

export function submit() {
  element("form", HTMLFormElement).dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
}

export function button(name: string) {
  return Array.from(container.querySelectorAll("button")).find((candidate) => candidate.textContent?.trim() === name);
}

export const first = {
  id: "635e6d96-edfa-417a-976d-5e7df718e19f",
  slug: "sunday-table",
  name: "Sunday Table",
  purpose: "Share food.",
  guidelines: "Make room for everyone.",
  theme: "clay",
  timeZone: "UTC", hasLogo: false, features: ["members-directory", "discussions", "meetups", "find-a-time", "meetup-feedback", "attendee-names", "chat", "announcements", "direct-messages", "direct-message-photos", "chat-photos", "join-notices", "attendance-notices"],
  membership: { displayName: "North at the table", role: "owner" },
};

export const second = {
  ...first,
  id: "f2bc488f-2120-4b20-b00d-cf188761c507",
  slug: "morning-grove",
  name: "Morning Grove",
  membership: { displayName: "North in the grove", role: "owner" },
};

export const rescheduled: MeetupChangeNotice = {
  meetupId: "32fefb6c-9f10-4216-ad72-e182c2e36d02", title: "Recipe exchange", version: 2, needsReply: true,
  change: {
    kind: "updated", fields: ["start", "duration", "location", "arrival-note"], previousDurationMinutes: 60,
    previousTime: { startAt: "2030-06-15T17:00:00.000Z", planningZone: "America/Los_Angeles" },
  },
  currentTime: { startAt: "2030-06-16T17:00:00.000Z", planningZone: "America/Los_Angeles" }, currentDurationMinutes: 90,
};

export type Handler = (path: string, options?: RequestInit) => Response | Promise<Response>;

/** `handler` sees the member's community list only when `communities` is set; otherwise the list is empty for the header switcher's preload. */
export function mockApi(handler: Handler, unread?: Handler, { communities = false }: { communities?: boolean } = {}) {
  const fetcher = vi.fn((path: string, options?: RequestInit) => {
    if (path === "/api/session") return Promise.resolve(Response.json({ id: "north", email: "north@example.test" }));
    // The header switcher preloads on every signed-in page; its own spec covers it.
    if (path === "/api/me/communities/overview" || (path === "/api/me/communities" && !communities)) return Promise.resolve(Response.json([]));
    if (/^\/api\/communities\/[\w-]+\/members\/access$/.test(path)) {
      return Promise.resolve(Response.json({ members: [] }));
    }
    if (/^\/api\/communities\/[\w-]+\/direct-messages\/summary$/.test(path)) return Promise.resolve(Response.json({ unread: 0 }));
    // Guided setup has its own specs; here everyone has finished it.
    if (path === "/api/account/setup") return Promise.resolve(Response.json({ complete: true, steps: [] }));
    if (/^\/api\/communities\/[\w-]+\/setup$/.test(path)) return Promise.resolve(Response.json({ complete: true, repeat: false, steps: [] }));
    // Join and Create read Your Details; here nobody has saved any.
    if (path === "/api/account/details") {
      return Promise.resolve(Response.json({ revision: 0, details: { displayName: null, aboutMe: null, interests: null, town: null, website: null, birthday: null } }));
    }
    if (path === "/api/account/photo") return Promise.resolve(Response.json({ revision: 0, photoVersion: null, preference: "skip" }));
    // Home's required-fields card has its own spec; here no member is missing a required field.
    if (/^\/api\/communities\/[\w-]+\/profile-dates\/me\/required$/.test(path)) return Promise.resolve(Response.json({ missing: [], dismissed: false }));
    if (/^\/api\/communities\/[\w-]+\/chat\/unread$/.test(path)) {
      return Promise.resolve(unread ? unread(path, options) : Response.json({ announcements: 0, community: 0 }));
    }
    return Promise.resolve(handler(path, options));
  });
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

export const updatesSection = 'section[aria-labelledby="community-home-updates"]';

export const homePath = "/api/communities/" + first.id + "/home";

export const priorities = (changeNotices: MeetupChangeNotice[]) => ({ nextConfirmed: null, needsReply: [], changeNotices });

export const noUnread = { announcements: 0, community: 0 };

/** What `GET /api/communities/:id/home` answers: one entry for each enabled area that contributes data. */
export const home = (meetups: unknown = priorities([]), chat: unknown = noUnread, recentActivity: readonly CommunityActivityItem[] = []) => ({
  areas: [{ id: "meetups", data: meetups }, { id: "chat", data: chat }], recentActivity,
});

export const meetupId = "32fefb6c-9f10-4216-ad72-e182c2e36d02";

export const meetupsBase = "/api/communities/" + first.id + "/meetups";

export const meetupApi = meetupsBase + "/" + meetupId;

export const viewerZone = () => new Intl.DateTimeFormat().resolvedOptions().timeZone;

export const meetupFixture: MeetupDetail = {
  id: meetupId, title: "Recipe exchange", description: "Bring a recipe.", location: "Library kitchen",
  meetingUrl: "https://example.test/room", arrivalNote: "", status: "proposed", mode: "hybrid",
  startAt: "2030-06-15T17:00:00.000Z", planningZone: "America/Los_Angeles", durationMinutes: 60,
  organizerDisplayName: "North at the table", version: 1, proposalRevision: 1,
  counts: { yes: 0, maybe: 0, no: 0 }, attendees: [], awaitingReplyCount: 1, declineReasons: null,
  ownRsvp: { answer: null, participationMode: null, declineReason: null, version: 0 },
  ownAttendanceShown: true,
  canEdit: true, canReschedule: true, canConfirm: true, canCancel: true, canRsvp: false, canJoin: false, feedback: null,
};

export function select(name: string, value: string) {
  const field = element("[name=" + name + "]", HTMLSelectElement);
  field.value = value;
  field.dispatchEvent(new Event("change", { bubbles: true }));
}

export const listItem = (id: string, title: string, over: Partial<MeetupListSummary> = {}): MeetupListSummary => ({
  id, title, status: "proposed", mode: "hybrid", startAt: "2030-06-15T17:00:00.000Z", planningZone: "America/Los_Angeles",
  durationMinutes: 60, organizerDisplayName: "North at the table", ownAnswer: null, ...over,
});

export const emptyPage = { items: [], nextCursor: null, nextConfirmed: null, needsReply: [], changeNotices: [] };

export const sharedTopic = {
  id: "6769c75d-9da3-4f0f-a15c-75913abe7fd2", title: "Current topic", body: "Example body",
  authorDisplayName: "North", mentions: [], mentionsYou: false, photo: null, createdAt: "2026-12-12T00:00:00Z", canSetOutcome: false, outcome: null, photosEnabled: false,
};

export const ballotsBase = "/api/communities/" + first.id + "/meetup-ballots";

export const findUrl = "/c/" + first.slug + "/meetups/find-a-time";

/** Opens another page from scratch, as a new tab would. */
/** Unmounts the page and gives the next visit a fresh React root. */
export function remountRoot() {
  act(() => root.unmount());
  root = createRoot(container);
}

export async function visitAnother(path: string) {
  remountRoot();
  return visit(path);
}

export function mockStaff(staff: boolean, handler: Handler = () => Response.json({})) {
  return mockApi((path, options) => path === "/api/staff/session" ? Response.json({ staff }) : handler(path, options));
}

export { changelogImport, signOutRequest, signup, verification };
