import { useCallback, useEffect, useRef, useState } from "react";
import type { FocusEvent, KeyboardEvent } from "react";

/** Whether a menu or a sheet is open. It closes in the same step as `closeKey` changes, so it never shows over another page. */
export function useOpen(closeKey: string) {
  const [state, setState] = useState({ open: false, closeKey });
  if (state.closeKey !== closeKey) setState({ open: false, closeKey });
  const setOpen = useCallback((next: boolean | ((open: boolean) => boolean)) => {
    setState((current) => ({ ...current, open: typeof next === "function" ? next(current.open) : next }));
  }, []);
  return [state.open && state.closeKey === closeKey, setOpen] as const;
}

/**
 * Open and close behavior for a menu that is a disclosure: a trigger button and a popover of ordinary links and
 * buttons. It closes when `closeKey` changes (navigation), on an outside press, when focus moves to something
 * outside the menu, and on Escape, which also returns focus to the trigger.
 */
export function useDisclosure(closeKey: string) {
  const [open, setOpen] = useOpen(closeKey);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (event.target instanceof Node && !containerRef.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open, setOpen]);

  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== "Escape" || !open) return;
    setOpen(false);
    triggerRef.current?.focus();
  }

  function onBlur(event: FocusEvent) {
    if (event.relatedTarget instanceof Node && !containerRef.current?.contains(event.relatedTarget)) setOpen(false);
  }

  return { open, setOpen, containerRef, triggerRef, onKeyDown, onBlur };
}
