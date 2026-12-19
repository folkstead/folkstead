import { useId } from "react";
import type { ReactNode, RefObject } from "react";
import { Icon } from "./icons";
import { ModalDialog } from "./modal-dialog";

interface SheetProps {
  /** Names the sheet, in Title Case or as a question. The style capitalizes it, so it never holds text a member wrote. */
  title: string;
  /** Called for Close, Escape, a press on the dimmed page, and Android's Back button. Stop rendering the sheet to close it. */
  onClose: () => void;
  /** For the opener's `aria-controls`. */
  id?: string | undefined;
  /** The control focus returns to. Pass it when the sheet can open without that control having focus. */
  opener?: RefObject<HTMLElement> | undefined;
  children: ReactNode;
}

/**
 * A short list of choices over the page: a bottom sheet on phones and a centered dialog on wider screens. The page behind it is
 * inert. Render it only while it is open, and stop when the page, community or account it belongs to changes. Put links and
 * buttons in a list with the `sheet-rows` class, and a submit button in a `dialog-actions` row.
 */
export function Sheet({ title, onClose, id, opener, children }: SheetProps) {
  const headingId = useId();
  return <ModalDialog sheet id={id} labelledBy={headingId} onClose={onClose} opener={opener}>
    <div className="sheet-header">
      <span className="sheet-grab" aria-hidden="true" />
      <h2 id={headingId}>{title}</h2>
      <button type="button" className="icon-button" aria-label="Close" onClick={onClose}><Icon name="x" /></button>
    </div>
    {children}
  </ModalDialog>;
}
