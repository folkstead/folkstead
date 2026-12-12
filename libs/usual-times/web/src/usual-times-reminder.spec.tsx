import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NoticeContext } from "#platform/web";
import { UsualTimesReminderLine } from "./usual-times-reminder";

const notice = vi.fn<(message: string) => void>();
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

async function render(check: number) {
  const route = createRootRoute();
  const page = createRoute({
    getParentRoute: () => route, path: "/",
    component: () => <NoticeContext.Provider value={notice}><UsualTimesReminderLine check={check} /></NoticeContext.Provider>,
  });
  const target = createRoute({ getParentRoute: () => route, path: "/account/usual-times", component: () => null });
  const router = createRouter({ routeTree: route.addChildren([page, target]), history: createMemoryHistory({ initialEntries: ["/"] }) });
  await act(async () => { root.render(<RouterProvider router={router} />); await Promise.resolve(); });
}
const named = (name: string) => {
  const control = [...container.querySelectorAll("button")].find((item) => item.textContent === name);
  if (!control) throw new Error("Missing button " + name);
  return control;
};
const tap = (name: string) => act(async () => { named(name).click(); await Promise.resolve(); });
const reminder = (value: "setup" | "confirm" | null) => respond.mockResolvedValueOnce(Response.json({ slots: [], reminder: value }));
const text = () => container.querySelector("[role=group]")?.textContent ?? "";

describe("UsualTimesReminderLine", () => {
  it("fetches nothing until an RSVP is answered", async () => {
    await render(0);
    expect(respond).not.toHaveBeenCalled();
    expect(container.querySelector("[role=group]")).toBeNull();
  });

  it("asks a member with no times to set them up, or to say not now", async () => {
    reminder("setup");
    await render(1);
    expect(respond.mock.calls[0]?.[0]).toBe("/api/account/usual-times");
    expect(container.querySelector("[role=group]")?.getAttribute("aria-label")).toBe("Usual times");
    expect(text()).toContain("Tell organizers when you’re usually free.");
    expect(container.querySelector("a")?.textContent).toBe("Set usual times");
    expect(container.querySelector("a")?.getAttribute("href")).toBe("/account/usual-times");
    expect(container.querySelector("h2")).toBeNull();
    respond.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await tap("Not now");
    const [url, init] = respond.mock.calls[1] ?? [];
    expect(url).toBe("/api/account/usual-times/dismiss");
    expect(init?.method).toBe("PUT");
    expect(container.querySelector("[role=group]")).toBeNull();
    expect(notice).not.toHaveBeenCalled();
  });

  it("asks a member with stale times to confirm them", async () => {
    reminder("confirm");
    await render(1);
    expect(text()).toContain("Are your usual times still right?");
    expect(container.querySelector("a")?.getAttribute("aria-label")).toBe("Update usual times");
    respond.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await tap("Yes");
    expect(respond.mock.calls[1]?.[0]).toBe("/api/account/usual-times/confirm");
    expect(notice).toHaveBeenCalledWith("Usual times confirmed.");
    expect(container.querySelector("[role=group]")).toBeNull();
  });

  it("shows nothing when no reminder is due or the check fails", async () => {
    reminder(null);
    await render(1);
    expect(container.querySelector("[role=group]")).toBeNull();
    respond.mockResolvedValueOnce(Response.json({}, { status: 500 }));
    await render(2);
    expect(container.querySelector("[role=group]")).toBeNull();
  });

  it("keeps the line and shows an error when answering fails, disabling controls meanwhile", async () => {
    reminder("setup");
    await render(1);
    let fail: (response: Response) => void = () => undefined;
    respond.mockReturnValueOnce(new Promise<Response>((resolve) => { fail = resolve; }));
    await tap("Not now");
    expect(named("Not now").disabled).toBe(true);
    await act(async () => { fail(Response.json({}, { status: 500 })); await Promise.resolve(); });
    expect(container.querySelector("[role=alert]")?.textContent).toBe("We couldn’t save that. Try again.");
    expect(text()).toContain("Tell organizers when you’re usually free.");
    expect(named("Not now").disabled).toBe(false);
    expect(notice).not.toHaveBeenCalled();
  });
});
