import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Community } from "../../../../../libs/contracts/src/community";
import type { SelfUsualTimes } from "../../../../../libs/contracts/src/usual-times";
import { NoticeContext } from "../../state";
import { UsualTimesPage } from "./usual-times-page";

const community: Community = {
  id: "635e6d96-edfa-417a-976d-5e7df718e19f", slug: "sunday-table", name: "Sunday Table", purpose: "", guidelines: "", theme: "clay", hasLogo: false,
  membership: { displayName: "North", role: "member" },
};
const notice = vi.fn<(message: string) => void>();
const denied = vi.fn<() => void>();
const respond = vi.fn<(init: RequestInit | undefined) => Promise<Response>>();
const requestBody = (init: RequestInit | undefined) => typeof init?.body === "string" ? init.body : "";
let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  vi.stubGlobal("fetch", vi.fn<typeof fetch>((_input, init) => respond(init)));
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

async function show(initial: SelfUsualTimes = { slots: [], promptDue: false }) {
  const route = createRootRoute();
  const page = createRoute({
    getParentRoute: () => route, path: "/",
    component: () => <NoticeContext.Provider value={notice}><UsualTimesPage community={community} initial={initial} onAccessDenied={denied} /></NoticeContext.Provider>,
  });
  const profile = createRoute({ getParentRoute: () => route, path: "/c/$slug/profile", component: () => null });
  const router = createRouter({ routeTree: route.addChildren([page, profile]), history: createMemoryHistory({ initialEntries: ["/"] }) });
  await act(async () => { root.render(<RouterProvider router={router} />); await Promise.resolve(); });
}

const named = (name: string) => {
  const control = [...container.querySelectorAll("button")].find((item) => item.getAttribute("aria-label") === name || item.textContent === name);
  if (!control) throw new Error("Missing button " + name);
  return control;
};
const tap = (name: string) => act(async () => { named(name).click(); await Promise.resolve(); });
const text = () => container.textContent;

describe("UsualTimesPage", () => {
  it("shows the heading, privacy line, back link, and saved cells", async () => {
    await show({ slots: [{ day: "fri", part: "evening" }], promptDue: false });
    expect(container.querySelector("h1")?.textContent).toBe("When Are You Usually Free?");
    expect(text()).toContain("Organizers see how many members a time suits, never who.");
    expect(container.querySelector("a")?.textContent).toBe("Back to Profile");
    expect(named("Friday evening").getAttribute("aria-pressed")).toBe("true");
    expect(text()).not.toContain("Not now");
  });

  it("saves the draft, toasts, and uses the saved grid as the new baseline", async () => {
    const mon = { day: "mon", part: "morning" };
    respond.mockResolvedValue(Response.json({ slots: [mon], promptDue: false }));
    await show();
    await tap("Monday morning");
    expect(container.querySelector("form")?.hasAttribute("data-release-editing")).toBe(true);
    await tap("Save times");
    const init = respond.mock.calls[0]?.[0];
    expect(init?.method).toBe("PUT");
    expect(JSON.parse(requestBody(init))).toEqual({ slots: [mon] });
    expect(notice).toHaveBeenCalledWith("Usual times saved.");
    expect(container.querySelector("form")?.hasAttribute("data-release-editing")).toBe(false);
    expect(named("Monday morning").getAttribute("aria-pressed")).toBe("true");
  });

  it("keeps the draft and offers a retry when saving fails", async () => {
    respond.mockResolvedValueOnce(Response.json({}, { status: 500 }));
    await show();
    await tap("Monday morning");
    await tap("Save times");
    expect(container.querySelector("[role=alert]")?.textContent).toBe("We couldn’t save your usual times. Try again.");
    expect(named("Monday morning").getAttribute("aria-pressed")).toBe("true");
    expect(notice).not.toHaveBeenCalled();
    respond.mockResolvedValueOnce(Response.json({ slots: [{ day: "mon", part: "morning" }], promptDue: false }));
    await tap("Save times");
    expect(notice).toHaveBeenCalledWith("Usual times saved.");
    expect(container.querySelector("[role=alert]")).toBeNull();
  });

  it("does not submit twice while a save is pending", async () => {
    let finish: (response: Response) => void = () => undefined;
    respond.mockReturnValue(new Promise<Response>((resolve) => { finish = resolve; }));
    await show();
    await tap("Save times");
    const button = named("Save times");
    expect(button.disabled).toBe(true);
    await tap("Save times");
    await act(async () => { container.querySelector("form")?.requestSubmit(); await Promise.resolve(); });
    expect(respond).toHaveBeenCalledOnce();
    await act(async () => { finish(Response.json({ slots: [], promptDue: false })); await Promise.resolve(); });
    expect(named("Save times").disabled).toBe(false);
  });

  it("follows the access-lost pattern", async () => {
    respond.mockResolvedValue(Response.json({ code: "COMMUNITY_NOT_FOUND" }, { status: 404 }));
    await show();
    await tap("Save times");
    expect(denied).toHaveBeenCalledOnce();
    expect(container.querySelector("h1")?.textContent).toBe("This page is unavailable.");
  });
});
