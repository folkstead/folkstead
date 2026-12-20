/** Keeps a custom property on the page at an element's height, for styles that make room for it. Returns the cleanup. */
export function shareHeight(element: HTMLElement, property: `--${string}`, onChange?: () => void) {
  const { style } = document.documentElement;
  const measure = () => {
    style.setProperty(property, `${element.getBoundingClientRect().height}px`);
    onChange?.();
  };
  measure();
  const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure);
  observer?.observe(element, { box: "border-box" });
  return () => {
    observer?.disconnect();
    style.removeProperty(property);
  };
}
