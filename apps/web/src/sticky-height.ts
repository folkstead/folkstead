import { createContext, useLayoutEffect, useState } from "react";
import type { RefCallback } from "react";
import { compactBarHeight } from "@folkstead/ui/page-title";

/** Register the tabs when the community frame commits, including after asynchronous route loading. */
export const CommunityTabsRefContext = createContext<RefCallback<HTMLElement> | null>(null);

/** Follow the occupied height, including a second header row or a wrapped tab strip. */
export function useStickyHeight() {
  const [stickyHeight, setStickyHeight] = useState(compactBarHeight);
  const [bar, barRef] = useState<HTMLElement | null>(null);
  const [tabs, tabsRef] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const slot = bar?.parentElement;
    if (!bar || !slot) return;
    const root = document.documentElement;
    const measure = () => {
      if (getComputedStyle(slot).position !== "sticky") {
        setStickyHeight(compactBarHeight);
        root.style.removeProperty("--sticky-clearance");
        return;
      }
      const occupied = bar.offsetHeight + (tabs?.offsetHeight ?? 0);
      setStickyHeight(occupied);
      root.style.setProperty("--sticky-clearance", (occupied + 8) + "px");
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure);
    // The bar can shrink by removing padding while its content box keeps the same height.
    observer?.observe(bar, { box: "border-box" });
    observer?.observe(slot, { box: "border-box" });
    if (tabs) observer?.observe(tabs, { box: "border-box" });
    return () => {
      observer?.disconnect();
      root.style.removeProperty("--sticky-clearance");
    };
  }, [bar, tabs]);
  return { stickyHeight, barRef, tabsRef };
}
