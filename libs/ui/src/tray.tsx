import { useLayoutEffect, useRef } from "react";
import type { ReactNode } from "react";
import { shareHeight } from "./measured-height";
import { usePhone } from "./media-query";
import { useOnScreenKeyboard } from "./on-screen-keyboard";

interface TrayProps {
  /** Names the region for assistive technology, such as "Your reply". */
  label: string;
  className?: string | undefined;
  children: ReactNode;
}

/** Scrolls the focused control clear of a tray that has just appeared or grown over it. */
function clearFocus(tray: HTMLElement) {
  const focused = document.activeElement;
  if (!(focused instanceof HTMLElement) || focused === document.body || tray.contains(focused)) return;
  const control = focused.getBoundingClientRect();
  const { top, bottom } = tray.getBoundingClientRect();
  if (control.bottom > top && control.top < bottom) focused.scrollIntoView({ block: "nearest" });
}

/**
 * The page's one decision: a reply, the create action of a list, or a form's submit. On phones it floats above the tab bar, and
 * the page keeps room for it at its end, when focus scrolls, and under the toast. While the on-screen keyboard is open, and on
 * wider screens, it is a panel in the page. Render at most one, right after what it asks about, and never inside an element with
 * a transform or a filter, which would hold it in place.
 */
export function Tray({ label, className = "", children }: TrayProps) {
  const tray = useRef<HTMLElement>(null);
  const keyboard = useOnScreenKeyboard();
  const phone = usePhone();
  useLayoutEffect(() => {
    const node = tray.current;
    // In the page it takes its own room.
    if (!node || !["fixed", "sticky"].includes(getComputedStyle(node).position)) return;
    const release = shareHeight(node, "--tray-height", () => clearFocus(node));
    let frame = 0;
    const afterFocus = () => {
      cancelAnimationFrame(frame);
      // The browser may scroll to the target as part of moving focus.
      frame = requestAnimationFrame(() => clearFocus(node));
    };
    document.addEventListener("focusin", afterFocus);
    return () => {
      document.removeEventListener("focusin", afterFocus);
      cancelAnimationFrame(frame);
      release();
    };
  }, [keyboard, phone]);
  return <section ref={tray} className={`tray ${className}`.trim()} aria-label={label} data-in-page={keyboard ? "" : undefined}>{children}</section>;
}
