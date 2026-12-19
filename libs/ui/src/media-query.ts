import { useSyncExternalStore } from "react";

/** Whether a media query matches now, following changes. A browser without matchMedia never matches. */
export function useMediaQuery(query: string) {
  return useSyncExternalStore(
    (notify) => {
      if (typeof window.matchMedia !== "function") return () => undefined;
      const list = window.matchMedia(query);
      list.addEventListener?.("change", notify);
      return () => list.removeEventListener?.("change", notify);
    },
    () => typeof window.matchMedia === "function" && window.matchMedia(query).matches,
  );
}

/** Whether the screen is phone width, where the top bar holds the way back and the page's actions. */
export function usePhone() {
  return useMediaQuery("(max-width: 620px)");
}
