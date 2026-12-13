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
 * A native modal `<dialog>`: the page behind it is inert, focus stays inside, and the browser returns focus to the opener
 * when it closes. The first autofocus element, or else the first focusable one, has the initial focus.
 */
export function ModalDialog({ labelledBy, onClose, wide, children }: ModalDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const node = dialog.current;
    if (node && !node.open) node.showModal();
    // Closing the dialog some other way must leave the page usable.
    return () => { if (node?.open) node.close(); };
  }, []);
  return <dialog ref={dialog} className={wide ? "confirm-dialog confirm-dialog-wide" : "confirm-dialog"} aria-labelledby={labelledBy}
    onCancel={(event) => { event.preventDefault(); onClose(); }}>
    {children}
  </dialog>;
}
