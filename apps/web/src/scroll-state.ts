import { useEffect, useState } from "react";

const enterAt = 24;
const leaveBelow = 4;

/** The bar shrinks once the page is scrolled past 24px and grows back only below 4px, so it cannot flicker near either. */
export function nextScrolled(scrolled: boolean, position: number) {
  if (position > enterAt) return true;
  if (position < leaveBelow) return false;
  return scrolled;
}

/** Whether the window is scrolled away from the top, with hysteresis. Read once on mount, then once per frame of scrolling. */
export function useScrolled() {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    let frame = 0;
    const read = () => {
      frame = 0;
      setScrolled((current) => nextScrolled(current, window.scrollY));
    };
    const onScroll = () => {
      if (frame === 0) frame = window.requestAnimationFrame(read);
    };
    read();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame !== 0) window.cancelAnimationFrame(frame);
    };
  }, []);
  return scrolled;
}
