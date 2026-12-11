import { useEffect, useRef, useState } from "react";
import type { FocusEvent, KeyboardEvent } from "react";

/**
 * Open and close behavior for a menu that is a disclosure: a trigger button and a popover of ordinary links and
 * buttons. It closes when `closeKey` changes (navigation), on an outside press, when focus moves to something
 * outside the menu, and on Escape, which also returns focus to the trigger.
 */
export function useDisclosure(closeKey: string) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => setOpen(false), [closeKey]);
  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (event.target instanceof Node && !containerRef.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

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
