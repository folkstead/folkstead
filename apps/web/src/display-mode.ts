import { hookstate, useHookstate } from "@hookstate/core";

export const displayModes = { system: "System", light: "Light", dark: "Dark" } as const;
export type DisplayMode = keyof typeof displayModes;

// index.html repeats this key and resolution so the saved mode applies before first paint.
const storageKey = "folkstead.display-mode";
const darkQuery = "(prefers-color-scheme: dark)";

export function isDisplayMode(value: unknown): value is DisplayMode {
  return value === "system" || value === "light" || value === "dark";
}

function readSaved(): DisplayMode {
  try {
    const saved = window.localStorage.getItem(storageKey);
    return isDisplayMode(saved) ? saved : "system";
  } catch {
    return "system";
  }
}

const preference = hookstate<DisplayMode>(readSaved());

function applyMode() {
  const mode = preference.get();
  const dark = mode === "dark" || (mode === "system" && window.matchMedia(darkQuery).matches);
  document.documentElement.dataset.mode = dark ? "dark" : "light";
}

/** Applies the browser's display mode and keeps System in step with the device and other tabs. */
export function startDisplayMode() {
  applyMode();
  window.matchMedia(darkQuery).addEventListener("change", applyMode);
  window.addEventListener("storage", (event) => {
    if (event.key !== storageKey && event.key !== null) return;
    preference.set(readSaved());
    applyMode();
  });
}

export function setDisplayMode(mode: DisplayMode) {
  preference.set(mode);
  try {
    if (mode === "system") window.localStorage.removeItem(storageKey);
    else window.localStorage.setItem(storageKey, mode);
  } catch {
    // Without storage the choice lasts for this page; the next visit falls back to System.
  }
  applyMode();
}

export function useDisplayMode() {
  return useHookstate(preference).get();
}
