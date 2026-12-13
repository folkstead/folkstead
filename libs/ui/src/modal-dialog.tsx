import { useLayoutEffect, useRef } from "react";
import type { ReactNode } from "react";

interface ModalDialogProps {
  /** The id of the heading that names the dialog. */
  labelledBy: string;
  /** Called for Escape. Render the dialog only while it is open; unmounting it closes it. */
  onClose: () => void;
  /** A wider dialog that scrolls inside, and becomes a bottom sheet on phones. */
  wide?: boolean;
  children: ReactNode;
}

/**
 * Keeps the dialog inside the visible part of the page. An on-screen keyboard shrinks the visual viewport without resizing the
 * layout one that fixed elements use, so the dialog would sit behind the keyboard: this hands the visible area to the styles as
 * `--dialog-viewport-top` and `--dialog-viewport-bottom`, then brings the focused control back into view above any sticky actions.
 */
function followVisualViewport(dialog: HTMLDialogElement) {
  const viewport = window.visualViewport;
  if (!viewport) return () => undefined;
  let frame = 0;
  const update = () => {
    cancelAnimationFrame(frame);
    // A pinch zoom also shrinks the visual viewport; the dialog then keeps its usual place.
    const bottom = document.documentElement.clientHeight - viewport.height - viewport.offsetTop;
    if (viewport.scale !== 1 || bottom < 1) {
      dialog.style.removeProperty("--dialog-viewport-top");
      dialog.style.removeProperty("--dialog-viewport-bottom");
      return;
    }
    dialog.style.setProperty("--dialog-viewport-top", `${Math.max(0, viewport.offsetTop)}px`);
    dialog.style.setProperty("--dialog-viewport-bottom", `${bottom}px`);
    frame = requestAnimationFrame(() => {
      const focused = document.activeElement;
      if (!(focused instanceof HTMLElement) || !dialog.contains(focused)) return;
      focused.scrollIntoView({ block: "nearest" });
      const actions = dialog.querySelector(".dialog-actions");
      if (!actions || actions.contains(focused)) return;
      const overlap = focused.getBoundingClientRect().bottom - actions.getBoundingClientRect().top;
      if (overlap > 0) dialog.scrollTop += overlap;
    });
  };
  update();
  viewport.addEventListener("resize", update);
  viewport.addEventListener("scroll", update);
  dialog.addEventListener("focusin", update);
  return () => {
    cancelAnimationFrame(frame);
    viewport.removeEventListener("resize", update);
    viewport.removeEventListener("scroll", update);
    dialog.removeEventListener("focusin", update);
  };
}

/**
 * A native modal `<dialog>`: the page behind it is inert, focus stays inside, and the browser returns focus to the opener
 * when it closes. The first autofocus element, or else the first focusable one, has the initial focus. It stays above an
 * on-screen keyboard; give its buttons row the `dialog-actions` class to keep that row in view while the rest scrolls.
 */
export function ModalDialog({ labelledBy, onClose, wide, children }: ModalDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const node = dialog.current;
    if (node && !node.open) node.showModal();
    const stopFollowing = node ? followVisualViewport(node) : undefined;
    // Closing the dialog some other way must leave the page usable.
    return () => {
      stopFollowing?.();
      if (node?.open) node.close();
    };
  }, []);
  return <dialog ref={dialog} className={wide ? "confirm-dialog confirm-dialog-wide" : "confirm-dialog"} aria-labelledby={labelledBy}
    onCancel={(event) => { event.preventDefault(); onClose(); }}>
    {children}
  </dialog>;
}
