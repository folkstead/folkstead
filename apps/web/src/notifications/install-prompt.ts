import { isNative } from "#platform/web";
import { isInstalledWebApp, isIOSBrowser } from "./browser-push";

interface InstallPromptEvent extends Event {
  prompt(): Promise<{ outcome: "accepted" | "dismissed" }>;
}

declare global {
  interface WindowEventMap {
    beforeinstallprompt: InstallPromptEvent;
  }
}

const dismissalKey = "folkstead-install-tip-dismissed";
const listeners = new Set<() => void>();
let pending: InstallPromptEvent | undefined;
let dismissed = false;
let installed = false;

function changed() {
  for (const listener of listeners) listener();
}

export function startInstallPrompt() {
  if (isNative) return;
  try {
    dismissed = sessionStorage.getItem(dismissalKey) !== null;
  } catch {
    // Storage can be unavailable in a private or restricted browser.
  }
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    pending = event;
    changed();
  });
  window.addEventListener("appinstalled", () => {
    installed = true;
    pending = undefined;
    changed();
  });
  window.matchMedia?.("(display-mode: standalone)").addEventListener("change", changed);
}

export function subscribeToInstallPrompt(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function installPromptMode() {
  if (isNative || installed || dismissed || isInstalledWebApp()) return;
  if (isIOSBrowser()) return "ios";
  if (pending) return "browser";
}

export function dismissInstallPrompt() {
  dismissed = true;
  try { sessionStorage.setItem(dismissalKey, "yes"); } catch { /* Keep the in-memory dismissal. */ }
  changed();
}

export async function promptToInstall() {
  const event = pending;
  if (!event) return;
  pending = undefined;
  try {
    const result = await event.prompt();
    if (result.outcome === "accepted") installed = true;
    else dismissInstallPrompt();
  } finally {
    changed();
  }
}
