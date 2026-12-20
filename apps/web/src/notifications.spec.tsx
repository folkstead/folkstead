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

function soundSwitch() {
  const input = container.querySelector<HTMLInputElement>('input[role="switch"]');
  if (!input) throw new Error("Missing Chat Sounds switch");
  return input;
}

describe("Notifications page", () => {
  it("enables Chat sounds by default", () => {
    expect(container.querySelector("h1")?.textContent).toBe("Notifications");
    expect(soundSwitch().checked).toBe(true);
  });

  it("saves Off at once on this device and confirms with the toast", () => {
    act(() => soundSwitch().click());
    expect(window.localStorage.getItem(chatSoundsKey)).toBe("off");
    expect(soundSwitch().checked).toBe(false);
    expect(notices).toEqual(["Chat sounds turned off."]);
    act(() => soundSwitch().click());
    expect(window.localStorage.getItem(chatSoundsKey)).toBe("on");
    expect(notices.at(-1)).toBe("Chat sounds turned on.");
  });

  it("shows an inline error and keeps On when storage cannot save", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    act(() => soundSwitch().click());
    expect(container.querySelector("[role=alert]")?.textContent).toBe("We couldn’t save this setting on this device. Try again.");
    expect(soundSwitch().checked).toBe(true);
    expect(notices).toEqual([]);
  });

  it("follows a change made in another tab", () => {
    window.localStorage.setItem(chatSoundsKey, "off");
    act(() => { window.dispatchEvent(new StorageEvent("storage", { key: chatSoundsKey, newValue: "off" })); });
    expect(soundSwitch().checked).toBe(false);
  });

  it("says when the sound cannot play", async () => {
    vi.stubGlobal("AudioContext", class { resume() { return Promise.reject(new Error("blocked")); } close() { return Promise.resolve(); } });
    const button = [...container.querySelectorAll("button")].find((item) => item.textContent === "Play sound");
    await act(() => { button?.click(); return Promise.resolve(); });
    expect(container.querySelector("[role=alert]")?.textContent).toBe("We couldn’t play the sound. Check this device’s sound settings.");
  });
});
