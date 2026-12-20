import { useRouterState } from "@tanstack/react-router";
import { Fragment, useLayoutEffect } from "react";
import { SpinnerRing } from "@folkstead/ui/controls";
import { Icon } from "@folkstead/ui/icons";
import { drawLink } from "@folkstead/ui/page-title";
import type { PageAction } from "@folkstead/ui/page-title";
import { useDisclosure } from "./menu";

const menuId = "page-actions-menu";

/** A page's actions in the phone bar, in a menu when there are several or an action asks for it. */
export function BarActions({ actions }: { actions: readonly PageAction[] }) {
  const [first] = actions;
  if (first === undefined) return null;
  return actions.length === 1 && !first.inMenu ? <BarAction action={first} /> : <MoreActions actions={actions} />;
}

/** The icon, and while the action runs a spinner that takes its place after the loading delay. */
function ActionIcon({ name, pending }: { name: PageAction["icon"]; pending: boolean | undefined }) {
  return <><Icon name={name} size={22} />{pending && <span className="button-spinner"><SpinnerRing /></span>}</>;
}

function BarAction({ action }: { action: PageAction }) {
  if (action.link) return drawLink(action.link, { className: "bar-button", "aria-label": action.label }, <Icon name={action.icon} size={22} />);
  const { label, icon, onSelect, pending, disabled, expanded, controlRef } = action;
  return <button type="button" ref={controlRef} className="bar-button" aria-label={label} aria-expanded={expanded} aria-busy={pending || undefined}
    disabled={disabled || pending} onClick={onSelect}><ActionIcon name={icon} pending={pending} /></button>;
}

function MoreActions({ actions }: { actions: readonly PageAction[] }) {
  const href = useRouterState({ select: (state) => state.location.href });
  const { open, setOpen, containerRef, triggerRef, onKeyDown, onBlur } = useDisclosure(href);
  // The menu's button stands in for every action it holds, so a page can return focus to it.
  useLayoutEffect(() => {
    const held = actions.flatMap((action) => !action.link && action.controlRef ? [action.controlRef] : []);
    for (const ref of held) ref.current = triggerRef.current;
    return () => {
      for (const ref of held) ref.current = null;
    };
  }, [actions, triggerRef]);
  const pending = actions.some((action) => !action.link && action.pending);
  return <div className="page-actions" ref={containerRef} onKeyDown={onKeyDown} onBlur={onBlur}>
    <button type="button" ref={triggerRef} className="bar-button" aria-label="More actions" aria-busy={pending || undefined}
      aria-expanded={open} aria-controls={open ? menuId : undefined} onClick={() => setOpen((current) => !current)}>
      <ActionIcon name="more" pending={pending} />
    </button>
    {open && <div className="menu-popover" id={menuId}>
      {actions.map((action) => {
        const content = <><Icon name={action.icon} />{action.label}</>;
        if (action.link) return <Fragment key={action.label}>{drawLink(action.link, {}, content)}</Fragment>;
        return <button key={action.label} type="button" disabled={action.disabled || action.pending} onClick={() => {
          setOpen(false);
          triggerRef.current?.focus();
          action.onSelect();
        }}>{content}</button>;
      })}
    </div>}
  </div>;
}
