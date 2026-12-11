import { pointerIntersection } from "@dnd-kit/collision";
import { Accessibility } from "@dnd-kit/dom";
import { DragDropProvider, DragOverlay, PointerSensor, useDraggable, useDroppable } from "@dnd-kit/react";
import type { ReactNode } from "react";

export const dateTemplate = "date-template";

export interface DatePlacement {
  container: string;
  before: string | null;
}

const pointerSensors = [PointerSensor];

export function DateDragCanvas({ children, onDrop, announce }: {
  children: ReactNode;
  onDrop: (source: string, placement: DatePlacement) => void;
  announce: (message: string) => void;
}) {
  // Keyboard placement uses the native add and move buttons, with announcements from the settings form.
  return <DragDropProvider sensors={pointerSensors}
    plugins={(defaults) => defaults.filter((plugin) => plugin !== Accessibility)}
    onDragStart={({ operation: { source } }) => {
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
      {(source) => <span aria-hidden="true">{typeof source.data.name === "string" ? source.data.name : "Date"}</span>}
    </DragOverlay>
  </DragDropProvider>;
}

export function DateToolbox({ id, disabled, onAdd }: { id: string; disabled: boolean; onAdd: () => void }) {
  const drag = useDraggable({ id: dateTemplate, disabled, data: { name: "Date" } });
  return <section className="date-toolbox" aria-label="Widget toolbox">
    <h3>Widgets</h3>
    <button type="button" id={id} className="date-toolbox-widget" ref={drag.ref} disabled={disabled}
      aria-label="Add date" data-dragging={drag.isDragging || undefined} onClick={onAdd}>
      <span aria-hidden="true">⠿</span> Date
    </button>
    <p className="hint">Drag Date into the layout, or select it to add one.</p>
  </section>;
}

export function DateWidget({ id, name, container, disabled, selected, children }: {
  id: string; name: string; container: string; disabled: boolean; selected: boolean; children: ReactNode;
}) {
  const drag = useDraggable({ id, disabled, data: { name } });
  const drop = useDroppable({ id: `before:${id}`, disabled, data: { container, before: id }, collisionDetector: pointerIntersection });
  return <li aria-label={name} ref={drop.ref} data-drop-target={drop.isDropTarget || undefined}>
    <div ref={drag.ref} className="date-field-row" data-editing={selected || undefined} data-dragging={drag.isDragging || undefined}
      data-drag-disabled={disabled || undefined}>
      <span className="date-drag-handle" ref={drag.handleRef} aria-hidden="true" title={`Drag ${name}`}>⠿</span>
      {children}
    </div>
  </li>;
}

export function DateAddTarget({ container, name, id, disabled, onAdd }: {
  container: string; name: string; id: string; disabled: boolean; onAdd: () => void;
}) {
  const drop = useDroppable({ id: `end:${container}`, disabled, data: { container, before: null }, collisionDetector: pointerIntersection });
  return <div className="date-add-target" data-drop-target={drop.isDropTarget || undefined} ref={drop.ref}>
    <button id={id} type="button" className="date-text-button" aria-label={`Add widget to ${name}`} disabled={disabled} onClick={onAdd}>
      <span aria-hidden="true">+ </span>Add widget
    </button>
  </div>;
}
