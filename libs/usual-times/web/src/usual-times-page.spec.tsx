import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SelfUsualTimes } from "#usual-times/contracts";
import { NoticeContext } from "#platform/web";
import { UsualTimesPage } from "./usual-times-page";

const notice = vi.fn<(message: string) => void>();
const signedOut = vi.fn<() => void>();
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

async function show(initial: SelfUsualTimes = { slots: [], reminder: "setup" }) {
  const page = () => <NoticeContext.Provider value={notice}><UsualTimesPage initial={initial} onSignedOut={signedOut} /></NoticeContext.Provider>;
  const router = createRouter({ routeTree: createRootRoute({ component: page }), history: createMemoryHistory() });
  await act(async () => {
    await router.load();
    root.render(<RouterProvider router={router} />);
    await Promise.resolve();
  });
}

const named = (name: string) => {
  const control = [...container.querySelectorAll("button")].find((item) => item.getAttribute("aria-label") === name || item.textContent === name);
  if (!control) throw new Error("Missing button " + name);
  return control;
};
const tap = (name: string) => act(async () => { named(name).click(); await Promise.resolve(); });
const text = () => container.textContent;

describe("UsualTimesPage", () => {
  it("explains which times to include and shows the scope, privacy, and saved cells", async () => {
    await show({ slots: [{ day: "fri", part: "evening" }], reminder: null });
    expect(container.querySelector("h1")?.textContent).toBe("Usual Times");
    expect(container.querySelector("h2")?.textContent).toBe("When are you available for group meetups?");
    expect(text()).toContain("Include times you already keep for other groups. These are times you could meet, not a promise to come.");
    expect(text()).toContain("Organizers see how many members a time suits, never who.");
    expect(text()).toContain("These times apply in all your communities.");
    expect(text()).toContain("Your Yes stays if a meetup moves to a usual time that same day. Others may guess you’re free then.");
    expect(text()).toContain("Where you show Available to call, the badge follows these times.");
    expect([...container.querySelectorAll("a")].map((link) => link.textContent)).toEqual(["Back to Your Communities"]);
    expect(named("Friday evening").getAttribute("aria-pressed")).toBe("true");
    expect(text()).not.toContain("Not now");
  });

  it("saves the draft, toasts, and uses the saved grid as the new baseline", async () => {
    const mon = { day: "mon", part: "morning" };
    respond.mockResolvedValue(Response.json({ slots: [mon], reminder: null }));
    await show();
    await tap("Monday morning");
    expect(container.querySelector("form")?.hasAttribute("data-release-editing")).toBe(true);
    await tap("Save times");
    const init = respond.mock.calls[0]?.[0];
    expect(init?.method).toBe("PUT");
    expect(JSON.parse(requestBody(init))).toEqual({ slots: [mon], timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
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
    respond.mockResolvedValueOnce(Response.json({ slots: [{ day: "mon", part: "morning" }], reminder: null }));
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
    await act(async () => { finish(Response.json({ slots: [], reminder: null })); await Promise.resolve(); });
    expect(named("Save times").disabled).toBe(false);
  });

  it("lets an account confirm its saved times without editing the grid", async () => {
    const slots = [{ day: "fri", part: "evening" }] as const;
    respond.mockResolvedValue(Response.json({ slots, reminder: null }));
    await show({ slots: [...slots], reminder: "confirm" });
    expect(container.querySelector(".save-bar")).toBeNull();
    await tap("Confirm times");
    expect(JSON.parse(requestBody(respond.mock.calls[0]?.[0]))).toMatchObject({ slots });
    expect(container.querySelector(".save-bar")).toBeNull();
  });

  it("re-checks the session when it has ended", async () => {
    respond.mockResolvedValue(Response.json({}, { status: 401 }));
    await show();
    await tap("Monday morning");
    await tap("Save times");
    expect(signedOut).toHaveBeenCalledOnce();
    expect(named("Monday morning").getAttribute("aria-pressed")).toBe("true");
  });
});
