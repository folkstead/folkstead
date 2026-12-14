import { useLayoutEffect, useState } from "react";
import type { RefObject } from "react";
import { compactBarHeight } from "@folkstead/ui/page-title";

/** Follow the occupied height, including a second header row or a wrapped tab strip. */
export function useStickyHeight(shellRef: RefObject<HTMLDivElement>, pathname: string) {
  const [height, setHeight] = useState(compactBarHeight);
  useLayoutEffect(() => {
    const shell = shellRef.current;
    const bar = shell?.querySelector<HTMLElement>(".topbar");
    const slot = bar?.parentElement;
    if (!shell || !bar || !slot) return;
    const tabs = shell.querySelector<HTMLElement>(".community-nav");
    const root = document.documentElement;
    const measure = () => {
      if (getComputedStyle(slot).position !== "sticky") return;
      const occupied = bar.offsetHeight + (tabs?.offsetHeight ?? 0);
      setHeight(occupied);
      root.style.setProperty("--sticky-clearance", (occupied + 8) + "px");
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure);
    observer?.observe(bar);
    if (tabs) observer?.observe(tabs);
    return () => {
      observer?.disconnect();
      root.style.removeProperty("--sticky-clearance");
    };
  }, [shellRef, pathname]);
  return height;
}
