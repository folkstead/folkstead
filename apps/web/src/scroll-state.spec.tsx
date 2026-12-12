import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { nextScrolled, useScrolled } from "./scroll-state";

function Probe() {
  return <p data-scrolled={useScrolled() || undefined} />;
}

const frames: FrameRequestCallback[] = [];

/** Scrolls, then runs the animation frames the listener asked for. Several scroll events in one frame ask for one. */
function scrollTo(position: number, events = 1) {
  Object.defineProperty(window, "scrollY", { value: position, configurable: true });
  act(() => {
    for (let count = 0; count < events; count += 1) window.dispatchEvent(new Event("scroll"));
  });
  const asked = frames.length;
  act(() => {
    for (const frame of frames.splice(0)) frame(0);
  });
  return asked;
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  frames.length = 0;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => frames.push(callback));
  vi.stubGlobal("cancelAnimationFrame", () => undefined);
  Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it("enters the scrolled state past 24px and leaves it only below 4px", () => {
  expect(nextScrolled(false, 0)).toBe(false);
  expect(nextScrolled(false, 24)).toBe(false);
  expect(nextScrolled(false, 24.5)).toBe(true);
  // Between the two thresholds the state holds, so the bar cannot flicker around either one.
  expect(nextScrolled(true, 24)).toBe(true);
  expect(nextScrolled(true, 10)).toBe(true);
  expect(nextScrolled(true, 4)).toBe(true);
  expect(nextScrolled(true, 3.9)).toBe(false);
  expect(nextScrolled(false, 10)).toBe(false);
  expect(nextScrolled(false, 4)).toBe(false);
});

it("follows the window scroll with hysteresis and reads the position when it mounts", () => {
  Object.defineProperty(window, "scrollY", { value: 120, configurable: true });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    act(() => root.render(<Probe />));
    expect(container.firstElementChild?.hasAttribute("data-scrolled")).toBe(true);
    scrollTo(10);
    expect(container.firstElementChild?.hasAttribute("data-scrolled")).toBe(true);
    scrollTo(3);
    expect(container.firstElementChild?.hasAttribute("data-scrolled")).toBe(false);
    scrollTo(10);
    expect(container.firstElementChild?.hasAttribute("data-scrolled")).toBe(false);
    expect(scrollTo(30, 5)).toBe(1);
    expect(container.firstElementChild?.hasAttribute("data-scrolled")).toBe(true);
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});

it("stops listening when it unmounts", () => {
  const removed = vi.spyOn(window, "removeEventListener");
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  act(() => root.render(<Probe />));
  act(() => root.unmount());
  container.remove();
  expect(removed).toHaveBeenCalledWith("scroll", expect.any(Function));
  removed.mockRestore();
});
