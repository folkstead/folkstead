import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Community } from "@folkstead/contracts/community";
import type { SelfProfileDates } from "#profile-dates/contracts";
import { missingRequired, OwnProfileRequiredPrompt, RequiredProfileCard, requiredHint } from "./required-profile";

const community: Community = {
  id: "635e6d96-edfa-417a-976d-5e7df718e19f", slug: "sunday-table", name: "Sunday Table", purpose: "Share food.",
  guidelines: "Make room for everyone.", theme: "clay", timeZone: "UTC", hasLogo: false, features: ["members-directory"], membership: { displayName: "North", role: "member" },
};
const phoneId = "20000000-0000-4000-8000-000000000001";
const aboutId = "20000000-0000-4000-8000-000000000002";
const choiceId = "20000000-0000-4000-8000-000000000003";
const optionId = "40000000-0000-4000-8000-000000000001";
const section = (fieldIds: string[]) => ({ id: "30000000-0000-4000-8000-000000000001", name: "About", icon: null, fieldIds, subsections: [] });
const self = (fields: SelfProfileDates["fields"], fieldIds: string[]): SelfProfileDates => ({
  revision: 1, membershipId: "50000000-0000-4000-8000-000000000001", displayName: "North", photoVersion: null, fields, layout: { sections: [section(fieldIds)] }, inactiveEntries: [], celebration: null,
});
const phone = (value: string | null, required = true): SelfProfileDates["fields"][number] => ({
  id: phoneId, name: "Phone", helpText: "", type: "phone", required, sharing: "member-chooses", value, shared: false, recipients: [], version: 0,
});
const about = (value: string | null): SelfProfileDates["fields"][number] => ({
  id: aboutId, name: "About me", helpText: "", type: "text", required: true, sharing: "community-visible", format: "short", value, shared: false, version: 0,
});
const choice = (selectedOptionIds: string[]): SelfProfileDates["fields"][number] => ({
  id: choiceId, name: "Interests", helpText: "", type: "choice", required: true, sharing: "community-visible", selection: "multiple",
  options: [{ id: optionId, label: "Hosting" }], selectedOptionIds, shared: false, version: 0,
});

describe("missingRequired and requiredHint", () => {
  it("lists required fields without a value in layout order, per type", () => {
    const profile = self([about(null), phone(null), choice([])], [choiceId, phoneId, aboutId]);
    expect(missingRequired(profile)).toEqual([{ id: choiceId, name: "Interests" }, { id: phoneId, name: "Phone" }, { id: aboutId, name: "About me" }]);
    expect(missingRequired(self([about("Hi"), phone("+14155550106"), choice([optionId])], [aboutId, phoneId, choiceId]))).toEqual([]);
    expect(missingRequired(self([phone(null, false)], [phoneId]))).toEqual([]);
  });

  it("marks required fields in their hint", () => {
    expect(requiredHint({ required: true, helpText: "" })).toBe("Required");
    expect(requiredHint({ required: true, helpText: "Include a country code." })).toBe("Required. Include a country code.");
    expect(requiredHint({ required: false, helpText: "Include a country code." })).toBe("Include a country code.");
  });
});

const respond = vi.fn<(url: string, init: RequestInit | undefined) => Promise<Response>>();
let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  vi.stubGlobal("fetch", vi.fn<typeof fetch>((input, init) => respond(typeof input === "string" ? input : "", init)));
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

async function render(element: ReactNode) {
  const route = createRootRoute();
  const page = createRoute({ getParentRoute: () => route, path: "/", component: () => element });
  const target = createRoute({ getParentRoute: () => route, path: "/c/$slug/profile", component: () => null });
  const router = createRouter({ routeTree: route.addChildren([page, target]), history: createMemoryHistory({ initialEntries: ["/"] }) });
  await act(async () => { root.render(<RouterProvider router={router} />); await Promise.resolve(); });
}
const requiredPath = "/api/communities/" + community.id + "/profile-dates/me/required";
const answer = (missing: { id: string; name: string }[], dismissed: boolean) =>
  respond.mockResolvedValueOnce(Response.json({ missing, dismissed }));
const missing = [{ id: phoneId, name: "Phone" }, { id: aboutId, name: "About me" }];

describe("OwnProfileRequiredPrompt", () => {
  it("does not request required fields on another member's profile", async () => {
    await render(<OwnProfileRequiredPrompt community={community} isViewer={false} />);
    expect(respond).not.toHaveBeenCalled();
    expect(container.textContent).toBe("");
  });

  it("lists the missing fields with an Edit Profile link, even after the Home card was dismissed", async () => {
    answer(missing, true);
    await render(<OwnProfileRequiredPrompt community={community} isViewer />);
    expect(respond.mock.calls[0]?.[0]).toBe(requiredPath);
    expect(container.textContent).toContain("Phone and About me");
    const link = container.querySelector("a");
    expect(link?.textContent).toBe("Edit Profile");
    expect(link?.getAttribute("href")).toBe("/c/sunday-table/profile");
    expect(container.querySelector("button")).toBeNull();
  });

  it("shows nothing once every required field has a value or when the request fails", async () => {
    answer([], false);
    await render(<OwnProfileRequiredPrompt community={community} isViewer />);
    expect(container.textContent).toBe("");
    act(() => root.unmount());
    root = createRoot(container);
    respond.mockResolvedValueOnce(new Response(null, { status: 500 }));
    await render(<OwnProfileRequiredPrompt community={community} isViewer />);
    expect(container.textContent).toBe("");
  });
});

describe("RequiredProfileCard", () => {
  const tap = (name: string) => act(async () => {
    const control = [...container.querySelectorAll("button")].find((item) => item.textContent === name);
    if (!control) throw new Error("Missing button " + name);
    control.click();
    await Promise.resolve();
  });

  it("asks for the missing fields and hides after Not now, which is saved on the server", async () => {
    answer(missing, false);
    await render(<RequiredProfileCard community={community} />);
    expect(container.querySelector("h2")?.textContent).toBe("Complete Your Profile");
    expect(container.textContent).toContain("Phone and About me");
    expect(container.querySelector("a")?.getAttribute("href")).toBe("/c/sunday-table/profile");
    respond.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await tap("Not now");
    const [url, init] = respond.mock.calls[1] ?? [];
    expect(url).toBe(requiredPath + "/dismissal");
    expect(init?.method).toBe("PUT");
    expect(JSON.parse(typeof init?.body === "string" ? init.body : "{}")).toEqual({ fieldIds: [phoneId, aboutId] });
    expect(container.querySelector("h2")).toBeNull();
    expect(window.localStorage.length + window.sessionStorage.length).toBe(0);
  });

  it("stays hidden when dismissed or complete", async () => {
    answer(missing, true);
    await render(<RequiredProfileCard community={community} />);
    expect(container.querySelector("h2")).toBeNull();
    act(() => root.unmount());
    root = createRoot(container);
    answer([], false);
    await render(<RequiredProfileCard community={community} />);
    expect(container.querySelector("h2")).toBeNull();
  });

  it("keeps the card and shows an error when dismissing fails", async () => {
    answer(missing, false);
    await render(<RequiredProfileCard community={community} />);
    respond.mockResolvedValueOnce(Response.json({ code: "BROKEN" }, { status: 500 }));
    await tap("Not now");
    expect(container.querySelector("h2")?.textContent).toBe("Complete Your Profile");
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("We couldn’t save that. Try again.");
  });
});

describe("OwnProfileRequiredPrompt for another member's profile", () => {
  it("asks for nothing when the profile is not the viewer's own", async () => {
    await render(<OwnProfileRequiredPrompt community={community} isViewer={false} />);
    expect(respond).not.toHaveBeenCalled();
    expect(container.textContent).toBe("");
  });
});
