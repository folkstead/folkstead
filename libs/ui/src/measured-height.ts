/** Keeps a custom property on the page at an element's height, for styles that make room for it. Returns the cleanup. */
export function shareHeight(element: HTMLElement, property: `--${string}`, onChange?: () => void) {
  return share(property, () => element.getBoundingClientRect().height, [element], onChange);
}

/**
 * Keeps a custom property on the page at the room from an element's top to the bottom of the screen, for what floats just
 * above it. The element can move without changing size, so its container, the window and scrolling are followed too.
 */
export function shareRoomFromBottom(element: HTMLElement, property: `--${string}`) {
  const room = () => window.innerHeight - element.getBoundingClientRect().top;
  const follow = () => document.documentElement.style.setProperty(property, `${room()}px`);
  const release = share(property, room, element.parentElement ? [element, element.parentElement] : [element]);
  window.addEventListener("resize", follow);
  window.addEventListener("scroll", follow, { capture: true, passive: true });
  return () => {
    window.removeEventListener("resize", follow);
    window.removeEventListener("scroll", follow, { capture: true });
    release();
  };
}

function share(property: `--${string}`, size: () => number, watched: Element[], onChange?: () => void) {
  const { style } = document.documentElement;
  const measure = () => {
    style.setProperty(property, `${size()}px`);
    onChange?.();
  };
  measure();
  const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure);
  for (const element of watched) observer?.observe(element, { box: "border-box" });
  return () => {
    observer?.disconnect();
    style.removeProperty(property);
  };
}
