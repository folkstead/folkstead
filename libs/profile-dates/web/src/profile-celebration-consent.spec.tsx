import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Community } from "@folkstead/contracts/community";
import type { SelfProfileDates } from "#profile-dates/contracts";
import { NoticeContext } from "#platform/web";
import { ProfileDateEditor } from "./profile-date-editor";

const community: Community = {
  id: "10000000-0000-4000-8000-000000000001", slug: "grove", name: "The Grove",
  purpose: "A place to gather", guidelines: "Be kind", theme: "grove", timeZone: "UTC", hasLogo: false, features: ["members-directory"],
  membership: { displayName: "Rae", role: "member" },
};
const soberId = "10000000-0000-4000-8000-000000000003";
const birthdayId = "10000000-0000-4000-8000-000000000004";
const sectionId = "10000000-0000-4000-8000-000000000005";
const dateField = (id: string, name: string, format: "full-date" | "month-day", value: string) => ({
  id, name, type: "date" as const, format, value, helpText: "", required: false, shared: false, version: 1,
  sharing: "member-chooses" as const, recipients: [],
});
const profile = (celebration: SelfProfileDates["celebration"]): SelfProfileDates => ({
  revision: 1, membershipId: "10000000-0000-4000-8000-000000000002", displayName: "Rae", photoVersion: null,
  fields: [dateField(birthdayId, "Birthday", "month-day", "01-01"), dateField(soberId, "Sober Date", "full-date", "2025-03-04")],
  layout: { sections: [{ id: sectionId, name: "Dates", icon: null, fieldIds: [birthdayId, soberId], subsections: [] }] },
  inactiveEntries: [], celebration,
});
const label = "Celebrate my milestones in Community Chat";
const hint = "Posts a celebration in Community Chat on your milestones, so members can work out your date even if it is private. Posts already made stay.";
const path = "/api/communities/" + community.id + "/profile-dates/me/" + soberId + "/celebration";

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let notices: string[];

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  notices = [];
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function render(initial: SelfProfileDates) {
  const page = () => <NoticeContext.Provider value={(message) => notices.push(message)}>
    <ProfileDateEditor community={community} initial={initial} />
  </NoticeContext.Provider>;
  const router = createRouter({ routeTree: createRootRoute({ component: page }), history: createMemoryHistory() });
  await act(async () => {
    await router.load();
    root.render(<RouterProvider router={router} />);
  });
}

const toggle = () => [...container.querySelectorAll<HTMLInputElement>("input[type=checkbox]")].find((input) => input.labels?.[0]?.textContent === label);
const flush = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));

it("renders nothing without a celebrated date", async () => {
  await render(profile(null));
  expect(toggle()).toBeUndefined();
  expect(container.textContent).not.toContain(label);
});

it("renders directly under the celebrated date, with its hint, and not under other dates", async () => {
  await render(profile({ fieldId: soberId, consent: false }));
  const control = toggle();
  expect(control?.checked).toBe(false);
  const forms = [...container.querySelectorAll("form")];
  expect(forms.map((form) => form.getAttribute("aria-label"))).toEqual(["Birthday", "Sober Date"]);
  expect(forms[1]?.parentElement?.nextElementSibling?.contains(control ?? null)).toBe(true);
  expect(forms[0]?.nextElementSibling).toBe(forms[1]);
  const described = control?.getAttribute("aria-describedby");
  expect(described && container.querySelector("#" + described)?.textContent).toBe(hint);
});

it("saves a consent, confirms it, and keeps it", async () => {
  const bodies: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn<typeof fetch>((input, init) => {
    expect(input).toBe(path);
    expect(init?.method).toBe("PUT");
    bodies.push(JSON.parse(typeof init?.body === "string" ? init.body : "{}"));
    return Promise.resolve(Response.json({ consent: true }));
  }));
  await render(profile({ fieldId: soberId, consent: false }));
  act(() => toggle()?.click());
  await flush();
  expect(bodies).toEqual([{ consent: true }]);
  expect(toggle()?.checked).toBe(true);
  expect(toggle()?.disabled).toBe(false);
  expect(notices).toEqual(["Celebration choice saved."]);
  const date = container.querySelector("form[aria-label='Sober Date']");
  expect(date?.textContent).toContain("Saved · Only me · Chat on");
  const warning = date?.querySelector("button[type=submit]")?.getAttribute("aria-describedby");
  expect(document.getElementById(warning ?? "")?.textContent).toContain("Existing posts stay in Chat.");
});

it("withdraws a consent", async () => {
  const bodies: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn<typeof fetch>((_input, init) => {
    bodies.push(JSON.parse(typeof init?.body === "string" ? init.body : "{}"));
    return Promise.resolve(Response.json({ consent: false }));
  }));
  await render(profile({ fieldId: soberId, consent: true }));
  expect(toggle()?.checked).toBe(true);
  act(() => toggle()?.click());
  await flush();
  expect(bodies).toEqual([{ consent: false }]);
  expect(toggle()?.checked).toBe(false);
  expect(notices).toEqual(["Celebration choice saved."]);
  const date = container.querySelector("form[aria-label='Sober Date']");
  expect(date?.textContent).toContain("Saved · Only me · Chat off");
  expect(date?.querySelector("button[type=submit]")?.hasAttribute("aria-describedby")).toBe(false);
});

it("is disabled inside its own control while saving", async () => {
  let finish: (response: Response) => void = () => undefined;
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(() => new Promise<Response>((resolve) => { finish = resolve; })));
  await render(profile({ fieldId: soberId, consent: false }));
  act(() => toggle()?.click());
  expect(toggle()?.disabled).toBe(true);
  expect(toggle()?.labels?.[0]?.textContent).toBe(label);
  await act(async () => { finish(Response.json({ consent: true })); await Promise.resolve(); });
  await flush();
  expect(toggle()?.disabled).toBe(false);
});

it("reverts and shows the error inline when saving fails", async () => {
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(() => Promise.resolve(Response.json({ code: "PROFILE_CELEBRATION_UNAVAILABLE" }, { status: 409 }))));
  await render(profile({ fieldId: soberId, consent: false }));
  act(() => toggle()?.click());
  await flush();
  expect(toggle()?.checked).toBe(false);
  expect(toggle()?.disabled).toBe(false);
  expect(container.querySelector("[role=alert]")?.textContent).toBe("This date is no longer celebrated. Refresh to see the latest.");
  expect(notices).toEqual([]);
});

it("requires a refresh before a date save when Chat consent could have changed", async () => {
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(() => Promise.resolve(new Response(null, { status: 500 }))));
  await render(profile({ fieldId: soberId, consent: true }));
  act(() => toggle()?.click());
  await flush();
  expect(toggle()?.checked).toBe(true);
  expect(container.querySelector("[role=alert]")?.textContent).toBe("We couldn’t confirm this choice. Refresh your profile to check it.");
  expect(toggle()?.disabled).toBe(true);
  const date = container.querySelector<HTMLInputElement>("input[type=date]");
  if (!date) throw new Error("Missing milestone date");
  expect(date.disabled).toBe(false);
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(date, "2025-04-05");
    date.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(date.closest("form")?.querySelector<HTMLButtonElement>("button[type=submit]")?.disabled).toBe(true);
});

it("shows nothing while Celebrations is off, when the profile carries no celebration, and makes no request", async () => {
  const fetcher = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetcher);
  await render(profile(null));
  expect(toggle()).toBeUndefined();
  expect(fetcher).not.toHaveBeenCalled();
});

it("shows the existing unavailable page when the choice is refused with 404 because Celebrations was just turned off", async () => {
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(() => Promise.resolve(new Response(null, { status: 404 }))));
  await render(profile({ fieldId: soberId, consent: false }));
  act(() => toggle()?.click());
  await flush();
  expect(container.querySelector("h1")?.textContent).toBe("This page is unavailable.");
  expect(toggle()).toBeUndefined();
  expect(notices).toEqual([]);
});
