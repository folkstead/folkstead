/** Keeps a custom property on the page at an element's height, for styles that make room for it. Returns the cleanup. */
export function shareHeight(element: HTMLElement, property: `--${string}`, onChange?: () => void) {
  return share(property, () => element.getBoundingClientRect().height, [element], onChange);
}

/**
 * Keeps a custom property on the page at an element's top edge, for what floats just above it. The edge is counted from the
 * top of the layout viewport, which fixed boxes are placed in. The element can move without changing size, so its
 * container, the window and scrolling are followed too.
 */
export function shareTop(element: HTMLElement, property: `--${string}`) {
  const top = () => element.getBoundingClientRect().top;
  const follow = () => document.documentElement.style.setProperty(property, `${top()}px`);
  const release = share(property, top, element.parentElement ? [element, element.parentElement] : [element]);
  window.addEventListener("resize", follow);
  window.addEventListener("scroll", follow, { passive: true });
  return () => {
    window.removeEventListener("resize", follow);
    window.removeEventListener("scroll", follow);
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
