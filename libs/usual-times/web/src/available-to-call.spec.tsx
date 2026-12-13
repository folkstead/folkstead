import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { communitySchema } from "@folkstead/contracts/community";
import type { AvailableToCallSetting } from "#usual-times/contracts";
import { NoticeContext } from "#platform/web";
import { availableToCallSetting, AvailableToCallSetting as Setting } from "./available-to-call";

const notice = vi.fn<(message: string) => void>();
const denied = vi.fn<() => void>();
const respond = vi.fn<(url: string, init: RequestInit | undefined) => Promise<Response>>();
const community = communitySchema.parse({
  id: "10000000-0000-4000-8000-000000000001", slug: "garden", name: "Garden", purpose: "", guidelines: "", theme: "grove", timeZone: "UTC",
  hasLogo: false, features: ["members-directory"], membership: { displayName: "Alice", role: "member" },
});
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

async function show(initial: AvailableToCallSetting) {
  const route = createRootRoute();
  const page = createRoute({
    getParentRoute: () => route, path: "/",
    component: () => <NoticeContext.Provider value={notice}><Setting community={community} initial={initial} onAccessDenied={denied} /></NoticeContext.Provider>,
  });
  const target = createRoute({ getParentRoute: () => route, path: "/account/usual-times", component: () => null });
  const router = createRouter({ routeTree: route.addChildren([page, target]), history: createMemoryHistory({ initialEntries: ["/"] }) });
  await act(async () => { root.render(<RouterProvider router={router} />); await Promise.resolve(); });
}
const checkbox = () => {
  const input = container.querySelector("input[type=checkbox]");
  if (!(input instanceof HTMLInputElement)) throw new Error("Missing checkbox");
  return input;
};
const toggle = () => act(async () => { checkbox().click(); await Promise.resolve(); });
const text = () => container.textContent;
const link = () => container.querySelector("a")?.textContent;

describe("availableToCallSetting", () => {
  it("belongs to the Available to Call feature and loads without a stored copy", async () => {
    respond.mockResolvedValue(Response.json({ on: true, hasUsualTimes: true }));
    expect(availableToCallSetting).toMatchObject({ id: "available-to-call", feature: "available-to-call" });
    const Panel = await availableToCallSetting.load(community, new AbortController().signal);
    expect(respond.mock.calls[0]?.[0]).toBe("/api/communities/10000000-0000-4000-8000-000000000001/available-to-call/me");
    expect(respond.mock.calls[0]?.[1]?.cache).toBe("no-store");
    expect(typeof Panel).toBe("function");
  });
});

describe("AvailableToCallSetting", () => {
  it("explains the badge and links to usual times when times are saved", async () => {
    await show({ on: false, hasUsualTimes: true });
    expect(container.querySelector("h2")?.textContent).toBe("Available to Call");
    expect(container.querySelector("label")?.textContent).toBe("Show when I’m available to call");
    expect(checkbox().checked).toBe(false);
    expect(checkbox().disabled).toBe(false);
    expect(text()).toContain("Members of Garden see an Available to call badge by your name during your usual times. They never see the times. Other communities are not affected.");
    expect(text()).toContain("Your usual times use the time zone of the device you saved them on.");
    expect(link()).toBe("Update usual times");
    expect(text().toLowerCase()).not.toContain("phone");
  });

  it("disables the switch until usual times are set", async () => {
    await show({ on: false, hasUsualTimes: false });
    expect(checkbox().disabled).toBe(true);
    expect(text()).toContain("Set your usual times first. The badge follows them.");
    expect(link()).toBe("Set usual times");
  });

  it("lets a member without usual times turn the badge off", async () => {
    await show({ on: true, hasUsualTimes: false });
    expect(checkbox().checked).toBe(true);
    expect(checkbox().disabled).toBe(false);
    expect(text()).toContain("Your badge is hidden until you set usual times.");
    expect(link()).toBe("Set usual times");
  });

  it("saves on change with the device zone, toasts, and keeps the new value", async () => {
    respond.mockResolvedValue(Response.json({ on: true, hasUsualTimes: true }));
    vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({ ...new Intl.DateTimeFormat().resolvedOptions(), timeZone: "Europe/Paris" });
    await show({ on: false, hasUsualTimes: true });
    await toggle();
    const [url, init] = respond.mock.calls[0] ?? [];
    expect(url).toBe("/api/communities/10000000-0000-4000-8000-000000000001/available-to-call/me");
    expect(init?.method).toBe("PUT");
    expect(JSON.parse(typeof init?.body === "string" ? init.body : "")).toEqual({ on: true, timeZone: "Europe/Paris" });
    expect(notice).toHaveBeenCalledWith("Available to call turned on.");
    expect(checkbox().checked).toBe(true);
    respond.mockResolvedValue(Response.json({ on: false, hasUsualTimes: true }));
    await toggle();
    expect(notice).toHaveBeenLastCalledWith("Available to call turned off.");
    expect(checkbox().checked).toBe(false);
  });

  it("leaves the zone out when the device reports an invalid one", async () => {
    respond.mockResolvedValue(Response.json({ on: true, hasUsualTimes: true }));
    vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({ ...new Intl.DateTimeFormat().resolvedOptions(), timeZone: "Not/AZone" });
    await show({ on: false, hasUsualTimes: true });
    await toggle();
    expect(JSON.parse(typeof respond.mock.calls[0]?.[1]?.body === "string" ? respond.mock.calls[0][1].body : "")).toEqual({ on: true });
  });

  it("disables the checkbox while saving", async () => {
    let finish: (response: Response) => void = () => undefined;
    respond.mockReturnValue(new Promise<Response>((resolve) => { finish = resolve; }));
    await show({ on: false, hasUsualTimes: true });
    await toggle();
    expect(checkbox().disabled).toBe(true);
    expect(container.querySelector("section")?.getAttribute("aria-busy")).toBe("true");
    await act(async () => { finish(Response.json({ on: true, hasUsualTimes: true })); await Promise.resolve(); });
    expect(checkbox().disabled).toBe(false);
  });

  it("keeps the saved value and offers a retry when saving fails", async () => {
    respond.mockResolvedValueOnce(Response.json({}, { status: 500 }));
    await show({ on: false, hasUsualTimes: true });
    await toggle();
    expect(container.querySelector("[role=alert]")?.textContent).toBe("We couldn’t save that. Try again.");
    expect(checkbox().checked).toBe(false);
    expect(notice).not.toHaveBeenCalled();
    respond.mockResolvedValueOnce(Response.json({ on: true, hasUsualTimes: true }));
    await toggle();
    expect(container.querySelector("[role=alert]")).toBeNull();
    expect(checkbox().checked).toBe(true);
  });

  it("reports lost access", async () => {
    respond.mockResolvedValue(Response.json({}, { status: 404 }));
    await show({ on: false, hasUsualTimes: true });
    await toggle();
    expect(denied).toHaveBeenCalledOnce();
  });

  it("shows the grid requirement when the API refuses to turn it on", async () => {
    respond.mockResolvedValue(Response.json({ code: "USUAL_TIMES_REQUIRED", message: "x" }, { status: 409 }));
    await show({ on: false, hasUsualTimes: true });
    await toggle();
    expect(checkbox().checked).toBe(false);
    expect(checkbox().disabled).toBe(true);
    expect(text()).toContain("Set your usual times first. The badge follows them.");
  });
});
