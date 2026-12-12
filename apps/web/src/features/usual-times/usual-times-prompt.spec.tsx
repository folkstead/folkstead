import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NoticeContext } from "../../state";
import { UsualTimesPrompt } from "./usual-times-prompt";

const communityId = "635e6d96-edfa-417a-976d-5e7df718e19f";
const notice = vi.fn<(message: string) => void>();
const respond = vi.fn<(url: string, init: RequestInit | undefined) => Promise<Response>>();
const requestBody = (init: RequestInit | undefined) => typeof init?.body === "string" ? init.body : "";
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

const render = (check: number) => act(async () => {
  root.render(<NoticeContext.Provider value={notice}><UsualTimesPrompt communityId={communityId} check={check} /></NoticeContext.Provider>);
  await Promise.resolve();
});
const named = (name: string) => {
  const control = [...container.querySelectorAll("button")].find((item) => item.getAttribute("aria-label") === name || item.textContent === name);
  if (!control) throw new Error("Missing button " + name);
  return control;
};
const tap = (name: string) => act(async () => { named(name).click(); await Promise.resolve(); });
const due = (promptDue: boolean) => respond.mockResolvedValueOnce(Response.json({ slots: [], promptDue }));

describe("UsualTimesPrompt", () => {
  it("fetches nothing until an RSVP is answered, then shows only when due", async () => {
    await render(0);
    expect(respond).not.toHaveBeenCalled();
    due(false);
    await render(1);
    expect(respond).toHaveBeenCalledOnce();
    expect(container.textContent).toBe("");
    due(true);
    await render(2);
    expect(container.querySelector("h2")?.textContent).toBe("When Are You Usually Free?");
    expect(container.textContent).toContain("Organizers see how many members a time suits, never who.");
    expect(container.querySelector("[role=group]")).not.toBeNull();
  });

  it("shows nothing when the check fails", async () => {
    respond.mockResolvedValueOnce(Response.json({}, { status: 500 }));
    await render(1);
    expect(container.textContent).toBe("");
  });

  it("saves the grid, toasts, and goes away", async () => {
    due(true);
    await render(1);
    await tap("Monday morning");
    respond.mockResolvedValueOnce(Response.json({ slots: [{ day: "mon", part: "morning" }], promptDue: false }));
    await tap("Save times");
    const [url, init] = respond.mock.calls[1] ?? [];
    expect(url).toBe("/api/communities/" + communityId + "/usual-times/me");
    expect(init?.method).toBe("PUT");
    expect(JSON.parse(requestBody(init))).toEqual({ slots: [{ day: "mon", part: "morning" }] });
    expect(notice).toHaveBeenCalledWith("Usual times saved.");
    expect(container.textContent).toBe("");
  });

  it("dismisses with Not now and no toast", async () => {
    due(true);
    await render(1);
    respond.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await tap("Not now");
    const [url, init] = respond.mock.calls[1] ?? [];
    expect(url).toBe("/api/communities/" + communityId + "/usual-times/me/prompt/dismiss");
    expect(init?.method).toBe("PUT");
    expect(notice).not.toHaveBeenCalled();
    expect(container.textContent).toBe("");
  });

  it("keeps the prompt and draft on failure, with both buttons disabled while pending", async () => {
    due(true);
    await render(1);
    await tap("Tuesday evening");
    let fail: (response: Response) => void = () => undefined;
    respond.mockReturnValueOnce(new Promise<Response>((resolve) => { fail = resolve; }));
    await tap("Save times");
    expect(named("Save times").disabled).toBe(true);
    expect(named("Not now").disabled).toBe(true);
    await act(async () => { fail(Response.json({}, { status: 500 })); await Promise.resolve(); });
    expect(container.querySelector("[role=alert]")?.textContent).toBe("We couldn’t save your usual times. Try again.");
    expect(named("Tuesday evening").getAttribute("aria-pressed")).toBe("true");

    respond.mockResolvedValueOnce(Response.json({}, { status: 500 }));
    await tap("Not now");
    expect(container.querySelector("[role=alert]")).not.toBeNull();
    expect(container.querySelector("h2")).not.toBeNull();
    expect(notice).not.toHaveBeenCalled();
  });
});
