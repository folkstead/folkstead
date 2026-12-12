import { hookstate, useHookstate } from "@hookstate/core";

export const displayModes = { light: "Light", dark: "Dark" } as const;
export type DisplayMode = keyof typeof displayModes;

// index.html repeats this key and default so the saved mode applies before first paint.
const storageKey = "folkstead.display-mode";

export function isDisplayMode(value: unknown): value is DisplayMode {
  return value === "light" || value === "dark";
}

/** Light unless this browser saved Dark; the device's color scheme does not choose the mode. */
function readSaved(): DisplayMode {
  try {
    const saved = window.localStorage.getItem(storageKey);
    return isDisplayMode(saved) ? saved : "light";
  } catch {
    return "light";
  }
}

const mode = hookstate<DisplayMode>(readSaved());

function applyMode() {
  document.documentElement.dataset.mode = mode.get();
  // Keep the browser's own chrome in step with the page. jsdom has no computed custom properties, so skip when empty.
  const background = getComputedStyle(document.documentElement).getPropertyValue("--background").trim();
  if (background) document.querySelector('meta[name="theme-color"]')?.setAttribute("content", background);
}

/** Applies the saved display mode and keeps it in step with changes made in other tabs. */
export function startDisplayMode() {
  applyMode();
  window.addEventListener("storage", (event) => {
    if (event.key !== storageKey && event.key !== null) return;
    mode.set(readSaved());
    applyMode();
  });
}

export function setDisplayMode(next: DisplayMode) {
  mode.set(next);
  try {
    window.localStorage.setItem(storageKey, next);
  } catch {
    // Without storage the choice lasts for this page; the next visit falls back to Light.
  }
  applyMode();
}

/** The mode the page is rendered in right now. */
export function useDisplayMode() {
  return useHookstate(mode).get();
}
