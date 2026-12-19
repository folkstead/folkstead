import { useBlocker } from "@tanstack/react-router";
import { Children, useId } from "react";
import type { ReactNode } from "react";
import { Button } from "./controls";
import { ModalDialog } from "./modal-dialog";
import { Tray } from "./tray";

interface SaveBarProps {
  /** Whether the form has changes that are not saved. The bar shows only while this is true, while a save is pending, or while it has children. */
  dirty: boolean;
  pending?: boolean | undefined;
  saveLabel?: string;
  saveDisabled?: boolean | undefined;
  onDiscard: () => void;
  discardLabel?: string;
  status?: string;
  /** Save errors and conflicts, shown above the buttons so they stay visible. */
  children?: ReactNode;
}

/**
 * The save bar for a form that edits persisted settings. Render it as the last child of the `<form>`, outside any `<fieldset>`
 * that disables while saving: it is the page's tray while the form has unsaved changes, and its primary button submits the
 * form. On wider screens it sticks to the bottom of the screen.
 */
export function SaveBar({ dirty, pending, saveLabel = "Save changes", saveDisabled, onDiscard, discardLabel = "Discard", status = "Unsaved changes", children }: SaveBarProps) {
  const hasMessages = Children.toArray(children).some((child) => child !== "");
  if (!dirty && !pending && !hasMessages) return null;
  return <Tray label={status} className="save-bar">
    {hasMessages && <div className="save-bar-messages">{children}</div>}
    <div className="save-bar-row">
      <p className="save-bar-status" role="status">{dirty && <><span className="save-bar-dot" aria-hidden="true" />{status}</>}</p>
      <div className="row">
        <Button type="button" variant="quiet" disabled={pending} onClick={onDiscard}>{discardLabel}</Button>
        <Button type="submit" pending={pending} disabled={saveDisabled}>{saveLabel}</Button>
      </div>
    </div>
  </Tray>;
}

interface DiscardChangesDialogProps {
  open: boolean;
  /** Keep editing. Also what Escape does. */
  onKeep: () => void;
  onDiscard: () => void;
  title?: string;
  children?: ReactNode;
}

/** A modal that asks whether to leave and lose unsaved changes. "Keep editing" has the initial focus. */
export function DiscardChangesDialog({ open, onKeep, onDiscard, title = "Discard unsaved changes?", children = "Your changes haven’t been saved." }: DiscardChangesDialogProps) {
  const headingId = useId();
  if (!open) return null;
  return <ModalDialog labelledBy={headingId} onClose={onKeep}>
    <h2 id={headingId}>{title}</h2>
    <p>{children}</p>
    <div className="row">
      <Button type="button" variant="secondary" autoFocus onClick={onKeep}>Keep editing</Button>
      <Button type="button" variant="danger" onClick={onDiscard}>Discard changes</Button>
    </div>
  </ModalDialog>;
}

/**
 * Asks before the member leaves a page with unsaved changes: in-app navigation shows the dialog, and closing or reloading the
 * tab shows the browser's own prompt. Render it once in the page, inside the router, with `when` set to the form's dirty state.
 */
export function UnsavedChangesGuard({ when, title, children }: { when: boolean; title?: string; children?: ReactNode }) {
  const blocker = useBlocker({
    shouldBlockFn: ({ current, next }) => when && current.pathname !== next.pathname,
    disabled: !when, enableBeforeUnload: when, withResolver: true,
  });
  const blocked = blocker.status === "blocked";
  const dialogProps = title === undefined ? {} : { title };
  return <DiscardChangesDialog open={blocked} {...dialogProps} onKeep={() => blocker.reset?.()} onDiscard={() => blocker.proceed?.()}>{children}</DiscardChangesDialog>;
}
