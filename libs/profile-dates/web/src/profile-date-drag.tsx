import { pointerIntersection } from "@dnd-kit/collision";
import { Accessibility } from "@dnd-kit/dom";
import { DragDropProvider, DragOverlay, PointerSensor, useDraggable, useDroppable } from "@dnd-kit/react";
import { useId, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Icon } from "@folkstead/ui/icons";
import type { IconName } from "@folkstead/ui/icons";
import { PlusIcon } from "./profile-date-settings-controls";

/** Widgets in toolbox and add-menu order. */
export const widgetKinds = ["date", "text", "link", "choice", "phone", "email"] as const;
export type WidgetKind = (typeof widgetKinds)[number];
export const widgetLabels: Record<WidgetKind, string> = {
  date: "Date", text: "Text", link: "Link", choice: "Choice", phone: "Phone", email: "Email",
};
export const widgetIcons: Record<WidgetKind, IconName> = {
  date: "calendar", text: "text", link: "link", choice: "choice", phone: "phone", email: "email",
};
const widgetTemplates: Record<WidgetKind, string> = {
  date: "date-template", text: "text-template", link: "link-template", choice: "choice-template",
  phone: "phone-template", email: "email-template",
};

/** The widget a toolbox template creates, or undefined when the dragged item is an existing field. */
export function templateKind(id: string) {
  return widgetKinds.find((kind) => widgetTemplates[kind] === id);
}

export interface DatePlacement {
  container: string;
  before: string | null;
}

const pointerSensors = [PointerSensor];
const rowMotion = "profile-date-row-motion";

export function useDateCanvasMotion() {
  const scope = useRef<HTMLElement>(null);
  const snapshot = useRef<{ positions: Map<string, number>; droppedId: string | undefined }>();

  function rows() {
    return scope.current?.querySelectorAll<HTMLElement>("[data-date-motion-row]") ?? [];
  }

  function stopRow(row: HTMLElement) {
    row.getAnimations().find((animation) => animation.id === rowMotion)?.cancel();
  }

  function stop() {
    if (typeof scope.current?.animate === "function") {
      for (const row of rows()) stopRow(row);
    }
  }

  function capture(droppedId?: string) {
    if (typeof scope.current?.animate !== "function" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const positions = new Map<string, number>();
    for (const row of rows()) {
      const id = row.dataset.dateMotionRow;
      if (id) positions.set(id, row.getBoundingClientRect().top);
    }
    stop();
    snapshot.current = { positions, droppedId };
  }

  useLayoutEffect(() => {
    const previous = snapshot.current;
    snapshot.current = undefined;
    if (!previous || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    for (const row of rows()) {
      const id = row.dataset.dateMotionRow;
      const before = id && previous.positions.get(id);
      if (typeof before !== "number") continue;
      const landed = id === previous.droppedId;
      const offset = landed ? -8 : before - row.getBoundingClientRect().top;
      if (Math.abs(offset) < 1) continue;
      // 180ms matches --duration-base.
      const animation = row.animate([
        { transform: `translateY(${offset}px)`, ...(landed ? { boxShadow: "inset 0 0 0 1px var(--ring)" } : {}) },
        { transform: "translateY(0)", ...(landed ? { boxShadow: "inset 0 0 0 1px transparent" } : {}) },
      ], { duration: 180, easing: "ease-out" });
      animation.id = rowMotion;
    }
  });

  return { scope, capture, stop };
}

export function DateDragCanvas({ children, onDrop, onDragStart, announce }: {
  children: ReactNode;
  onDrop: (source: string, placement: DatePlacement) => void;
  onDragStart: () => void;
  announce: (message: string) => void;
}) {
  // Keyboard placement uses the native add and move buttons, with announcements from the settings form.
  return <DragDropProvider sensors={pointerSensors}
    plugins={(defaults) => defaults.filter((plugin) => plugin !== Accessibility)}
    onDragStart={({ operation: { source } }) => {
      onDragStart();
      const name: unknown = source?.data.name;
      if (typeof name === "string") announce(`Dragging ${name}.`);
    }}
    onDragEnd={({ operation: { source, target }, canceled }) => {
      const container: unknown = target?.data.container;
      const before: unknown = target?.data.before;
      if (canceled || typeof source?.id !== "string" || typeof container !== "string" || before === source.id
        || (typeof before !== "string" && before !== null)) {
        announce("Drag ended. Layout unchanged.");
        return;
      }
      onDrop(source.id, { container, before });
    }}>
    {children}
    <DragOverlay className="date-drag-preview" dropAnimation={null}>
      {(source) => {
        const kind = widgetKinds.find((candidate) => widgetIcons[candidate] === source.data.icon);
        return <span aria-hidden="true">
          {kind && <Icon name={widgetIcons[kind]} size={16} />}
          {typeof source.data.name === "string" ? source.data.name : "Field"}
        </span>;
      }}
    </DragOverlay>
  </DragDropProvider>;
}

function ToolboxWidget({ kind, id, disabled, onAdd }: {
  kind: WidgetKind; id: string; disabled: boolean; onAdd: () => void;
}) {
  const label = widgetLabels[kind];
  const drag = useDraggable({ id: widgetTemplates[kind], disabled, data: { name: label, icon: widgetIcons[kind] } });
  return <button type="button" id={id} className="date-toolbox-widget" ref={drag.ref} disabled={disabled}
    aria-label={`Add ${kind}`} data-dragging={drag.isDragging || undefined} onClick={onAdd}>
    <Icon name={widgetIcons[kind]} size={20} /><span>{label}</span>
  </button>;
}

export function DateToolbox({ ids, disabled, onAdd }: {
  ids: Record<WidgetKind, string>; disabled: boolean; onAdd: (kind: WidgetKind) => void;
}) {
  return <section className="date-toolbox" aria-label="Widget Toolbox">
    <h3>Widgets</h3>
    <div className="date-toolbox-widgets">
      {widgetKinds.map((kind) => <ToolboxWidget key={kind} kind={kind} id={ids[kind]} disabled={disabled} onAdd={() => onAdd(kind)} />)}
    </div>
    <p className="date-toolbox-tip hint"><Icon name="lightbulb" size={14} /><span>Tip: Drag a widget into the layout, or select it to add one.</span></p>
  </section>;
}

export function DateWidget({ id, name, container, disabled, selected, children }: {
  id: string; name: string; container: string; disabled: boolean; selected: boolean; children: ReactNode;
}) {
  const drag = useDraggable({ id, disabled, data: { name } });
  const drop = useDroppable({ id: `before:${id}`, disabled, data: { container, before: id }, collisionDetector: pointerIntersection });
  return <li aria-label={name} ref={drop.ref} data-date-drop-row data-drop-target={drop.isDropTarget || undefined}>
    <div ref={drag.ref} className="date-widget-source" data-dragging={drag.isDragging || undefined}
      data-drag-disabled={disabled || undefined}>
      <div className="date-field-row" data-editing={selected || undefined} data-date-motion-row={id}>
        <span className="date-drag-handle" ref={drag.handleRef} aria-hidden="true" title={`Drag ${name}`}>⠿</span>
        {children}
      </div>
    </div>
  </li>;
}

export function DateEndTarget({ container, disabled }: { container: string; disabled: boolean }) {
  const drop = useDroppable({ id: `end:${container}`, disabled, data: { container, before: null }, collisionDetector: pointerIntersection });
  return <div className="date-end-target" aria-hidden="true" data-date-drop-end data-drop-target={drop.isDropTarget || undefined} ref={drop.ref}>
    <span>Drop field here</span>
  </div>;
}

/** Whether the bottom of a popup falls off the screen or sits under something drawn over it, such as a fixed bar. */
function hiddenBelow(popup: HTMLElement) {
  const { left, right, bottom } = popup.getBoundingClientRect();
  const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
  if (bottom > viewportHeight) return true;
  // jsdom has no layout, so it cannot hit-test.
  if (typeof document.elementFromPoint !== "function") return false;
  const top = document.elementFromPoint((left + right) / 2, bottom - 2);
  return top !== null && !popup.contains(top);
}

export function DateAddMenu({ name, id, disabled, onAdd }: { name: string; id: string; disabled: boolean; onAdd: (kind: WidgetKind) => void }) {
  const [open, setOpen] = useState(false);
  const [above, setAbove] = useState(false);
  const launcher = useRef<HTMLButtonElement>(null);
  const option = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const popupId = useId();
  const label = `Add widget to ${name}`;

  useLayoutEffect(() => {
    if (!open) {
      setAbove(false);
      return;
    }
    // Open upward when the screen's edge, the phone navigation, or the save bar would hide the end of the list.
    const list = popup.current;
    const button = launcher.current;
    if (list && button && hiddenBelow(list)) {
      const room = button.getBoundingClientRect();
      const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
      if (room.top > viewportHeight - room.bottom) setAbove(true);
    }
    option.current?.focus();
  }, [open]);

  return <div className="date-add-menu" onBlur={(event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }} onKeyDown={(event) => {
    if (!open || event.key !== "Escape") return;
    event.stopPropagation();
    setOpen(false);
    launcher.current?.focus();
  }}>
    <button type="button" ref={launcher} id={id} className="date-icon-button" aria-label={label} title={label}
      aria-expanded={open && !disabled} aria-controls={open && !disabled ? popupId : undefined} disabled={disabled} onClick={() => setOpen(!open)}>
      <PlusIcon />
    </button>
    {open && !disabled && <div ref={popup} className={above ? "date-add-menu-popup date-add-menu-popup-above" : "date-add-menu-popup"} id={popupId}>
      {widgetKinds.map((kind, index) => <button type="button" className="date-text-button" key={kind} ref={index === 0 ? option : undefined}
        onClick={() => { setOpen(false); onAdd(kind); }}><Icon name={widgetIcons[kind]} size={18} /><span>{widgetLabels[kind]}</span></button>)}
    </div>}
  </div>;
}
