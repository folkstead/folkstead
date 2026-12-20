import { useLayoutEffect, useRef } from "react";
import type { MouseEvent, PointerEvent, ReactNode, RefObject } from "react";

interface ModalDialogProps {
  /** The id of the heading that names the dialog. */
  labelledBy: string;
  /** Called for Escape. Render the dialog only while it is open; unmounting it closes it. */
  onClose: () => void;
  /** A wider dialog that scrolls inside, and becomes a bottom sheet on phones. */
  wide?: boolean;
  /** Set by `Sheet`, which is what a feature renders. */
  sheet?: boolean;
  id?: string | undefined;
  /** The control focus returns to, for a sheet. Without it, the one that had focus when the sheet opened. */
  opener?: RefObject<HTMLElement> | undefined;
  children: ReactNode;
}

/** A press on the dialog element itself and outside its box is a press on its backdrop. */
function onBackdrop(event: PointerEvent<HTMLDialogElement> | MouseEvent<HTMLDialogElement>) {
  if (event.target !== event.currentTarget) return false;
  const box = event.currentTarget.getBoundingClientRect();
  return event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom;
}

/**
 * Focuses the opener, or the page title when the opener is gone. The opener can leave the page together with the sheet, so
 * the title waits until that change is complete.
 */
function returnFocus(opener: HTMLElement | null) {
  opener?.focus({ preventScroll: true });
  queueMicrotask(() => {
    if (document.activeElement === null || document.activeElement === document.body) {
      document.querySelector<HTMLElement>("main h1")?.focus({ preventScroll: true });
    }
  });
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
export function ModalDialog({ labelledBy, onClose, wide, sheet = false, id, opener, children }: ModalDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pressedBackdrop = useRef(false);
  useLayoutEffect(() => {
    const node = dialog.current;
    const openedBy = opener?.current ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    if (node && !node.open) {
      // Before the sheet's styles hold the page still, which takes its scrollbar away.
      if (sheet) node.toggleAttribute("data-page-scrollbar", window.innerWidth > document.documentElement.clientWidth);
      node.showModal();
    }
    const stopFollowing = node ? followVisualViewport(node) : undefined;
    // Closing the dialog some other way must leave the page usable.
    return () => {
      stopFollowing?.();
      if (node?.open) node.close();
      if (sheet) returnFocus(openedBy);
    };
  }, [opener, sheet]);
  // A press must start and end on the backdrop, so letting go of a long press or a text selection there closes nothing.
  const backdrop = sheet ? {
    onPointerDown: (event: PointerEvent<HTMLDialogElement>) => { pressedBackdrop.current = onBackdrop(event); },
    onClick: (event: MouseEvent<HTMLDialogElement>) => { if (pressedBackdrop.current && onBackdrop(event)) onClose(); },
  } : {};
  return <dialog ref={dialog} id={id} className={`confirm-dialog${wide ? " confirm-dialog-wide" : ""}${sheet ? " sheet" : ""}`} aria-labelledby={labelledBy}
    onCancel={(event) => { event.preventDefault(); onClose(); }} {...backdrop}>
    {children}
  </dialog>;
}
