import { useEffect, useState } from "react";

/** Taller than any browser bar that comes and goes, and shorter than any on-screen keyboard. */
const keyboardHeight = 120;
const typed = 'textarea, [contenteditable="true"], input:not([type="checkbox"], [type="radio"], [type="button"], [type="submit"], [type="reset"], [type="file"], [type="range"], [type="color"])';

/**
 * The tallest the page has been at its present width. Some phones shrink the page itself for the keyboard, and then only its
 * earlier height tells. Followed from the start, because a control can first appear while the keyboard is already open.
 */
let tallest = { width: 0, height: 0 };
function pageHeight() {
  const { clientWidth: width, clientHeight: height } = document.documentElement;
  tallest = { width, height: width === tallest.width ? Math.max(height, tallest.height) : height };
  return tallest.height;
}
if (typeof window !== "undefined") {
  pageHeight();
  window.addEventListener("resize", pageHeight);
}

/**
 * Whether an on-screen keyboard covers part of the page. It opens for a field and stays open here until the page has its height
 * back, not just until the field loses focus, so a button does not move between a finger's press and its click.
 */
export function useOnScreenKeyboard() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () => {
      // A pinch zoom shows less of the page without hiding any of it.
      const covered = pageHeight() - viewport.height * viewport.scale > keyboardHeight;
      setOpen((current) => covered && (current || document.activeElement?.matches(typed) === true));
    };
    update();
    viewport.addEventListener("resize", update);
    document.addEventListener("focusin", update);
    return () => {
      viewport.removeEventListener("resize", update);
      document.removeEventListener("focusin", update);
    };
  }, []);
  return open;
}
