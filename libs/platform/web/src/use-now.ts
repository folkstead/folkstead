import { useSyncExternalStore } from "react";

const minute = 60_000;
const listeners = new Set<() => void>();
let timer: number | undefined;

/** The start of the current minute, so every reader on the page agrees and nothing renders between minutes. */
const currentMinute = () => Math.floor(Date.now() / minute) * minute;

function tick() {
  schedule();
  for (const listener of [...listeners]) listener();
}

/** Waits for the next minute to start. Local midnight starts one too. A hidden page waits for nothing. */
function schedule() {
  window.clearTimeout(timer);
  timer = document.visibilityState === "visible" ? window.setTimeout(tick, minute - Date.now() % minute) : undefined;
}

function subscribe(listener: () => void) {
  if (listeners.size === 0) {
    document.addEventListener("visibilitychange", tick);
    schedule();
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    document.removeEventListener("visibilitychange", tick);
    window.clearTimeout(timer);
    timer = undefined;
  };
}

/**
 * The current time to the minute, in milliseconds. It advances each minute while the page is visible, which includes
 * local midnight, and when the page returns to view. Every reader shares one timer, which runs only while there is one.
 */
export function useNow(): number {
  return useSyncExternalStore(subscribe, currentMinute);
}
