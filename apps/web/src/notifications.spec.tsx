import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chatSoundsKey } from "#chat/web";
import { NotificationsPage } from "./routes/notifications";
import { NoticeContext } from "#platform/web";

const container = document.createElement("div");
let root: ReturnType<typeof createRoot>;
let notices: string[];

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", () => Promise.resolve(Response.json({ communities: [], deviceAlerts: "unavailable" })));
  window.localStorage.clear();
  notices = [];
  document.body.append(container);
  root = createRoot(container);
  const app = createRouter({ routeTree: createRootRoute({ component: NotificationsPage }), history: createMemoryHistory() });
  await act(() => {
    root.render(<NoticeContext.Provider value={(text) => { notices.push(text); }}><RouterProvider router={app} /></NoticeContext.Provider>);
    return Promise.resolve();
  });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  window.localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const radio = (label: "On" | "Off") => {
  const input = [...container.querySelectorAll("label")].find((item) => item.textContent === label)?.querySelector("input");
  if (!input) throw new Error("Missing radio " + label);
  return input;
};

describe("Notifications page", () => {
  it("defaults Chat sounds to On", () => {
    expect(container.querySelector("h1")?.textContent).toBe("Notifications");
    expect(radio("On").checked).toBe(true);
    expect(radio("Off").checked).toBe(false);
  });

  it("saves Off at once on this device and confirms with the toast", () => {
    act(() => radio("Off").click());
    expect(window.localStorage.getItem(chatSoundsKey)).toBe("off");
    expect(radio("Off").checked).toBe(true);
    expect(notices).toEqual(["Chat sounds turned off."]);
    act(() => radio("On").click());
    expect(window.localStorage.getItem(chatSoundsKey)).toBe("on");
    expect(notices.at(-1)).toBe("Chat sounds turned on.");
  });

  it("shows an inline error and keeps On when storage cannot save", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    act(() => radio("Off").click());
    expect(container.querySelector("[role=alert]")?.textContent).toBe("We couldn’t save this setting on this device. Try again.");
    expect(radio("On").checked).toBe(true);
    expect(notices).toEqual([]);
  });

  it("follows a change made in another tab", () => {
    window.localStorage.setItem(chatSoundsKey, "off");
    act(() => { window.dispatchEvent(new StorageEvent("storage", { key: chatSoundsKey, newValue: "off" })); });
    expect(radio("Off").checked).toBe(true);
  });

  it("says when the sound cannot play", async () => {
    vi.stubGlobal("AudioContext", class { resume() { return Promise.reject(new Error("blocked")); } close() { return Promise.resolve(); } });
    const button = [...container.querySelectorAll("button")].find((item) => item.textContent === "Play sound");
    await act(() => { button?.click(); return Promise.resolve(); });
    expect(container.querySelector("[role=alert]")?.textContent).toBe("We couldn’t play the sound. Check this device’s sound settings.");
  });
});
