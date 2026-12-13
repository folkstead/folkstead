import { Fragment } from "react";
import { MoveControls } from "@folkstead/ui/controls";
import type { DateSection, DateSubsection, NewField, SettingsField } from "./profile-date-layout";
import { Icon } from "@folkstead/ui/icons";
import { DateAddMenu, DateEndTarget, DateWidget, widgetIcons } from "./profile-date-drag";
import type { DatePlacement, WidgetKind } from "./profile-date-drag";
import { fieldDetail } from "./profile-date-settings-controls";

export type Selection = { kind: "field" | "group"; id: string };
export type PendingField = { field: NewField; placement: DatePlacement; launcher: string };

export function groupName(group: DateSubsection, parent?: DateSection) {
  return group.name.trim() || (parent ? "Untitled subsection" : "Untitled section");
}

export function FieldList({ ids, container, definitions, pending, selection, prefix, disabled, onInspect, onMove }: {
  ids: string[]; container: string; definitions: Map<string, SettingsField>; pending: PendingField | undefined;
  selection: Selection | undefined; prefix: string; disabled: boolean;
  onInspect: (id: string) => void;
  onMove: (move: { id: string; name: string; container: string; index: number; offset: -1 | 1 }) => void;
}) {
  const pendingBefore = pending?.placement.container === container ? pending.placement.before : undefined;
  const pendingWidget = <li className="date-pending-widget" aria-label={`Pending ${pending?.field.type} widget`}>New {pending?.field.type} <span>Pending</span></li>;
  return <>
    {(ids.length > 0 || pendingBefore !== undefined) && <ul className="date-list">{ids.map((id, index) => {
      const field = definitions.get(id);
      if (!field) return null;
      const fieldName = field.name.trim() || `Untitled ${field.type}`;
      const selected = selection?.kind === "field" && selection.id === id && !pending;
      return <Fragment key={id}>
        {pendingBefore === id && pendingWidget}
        <DateWidget id={id} name={fieldName} container={container} disabled={disabled} selected={selected}>
          <button type="button" id={prefix + id} className="date-field-name" aria-pressed={selected}
            aria-label={`Edit ${fieldName}`} aria-controls={prefix + "inspector"} aria-disabled={!!pending || undefined}
            aria-describedby={prefix + "details:" + id}
            onClick={() => onInspect(id)}>
            <span className="date-field-type" aria-hidden="true"><Icon name={widgetIcons[field.type]} size={16} /></span>
            <span>{fieldName}</span>
            <span className="hint" id={prefix + "details:" + id}>{fieldDetail(field)}</span>
          </button>
          <MoveControls name={fieldName} index={index} count={ids.length} disabled={disabled}
            onMove={(offset) => onMove({ id, name: fieldName, container, index, offset })} />
        </DateWidget>
      </Fragment>;
    })}{pendingBefore === null && pendingWidget}</ul>}
    <DateEndTarget container={container} disabled={disabled} />
  </>;
}

export function GroupHeader({ group, parent, index, count, prefix, selected, locked, disabled, onInspect, onMove, onAdd }: {
  group: DateSubsection; parent?: DateSection | undefined; index: number; count: number; prefix: string;
  selected: boolean; locked: boolean; disabled: boolean;
  onInspect: () => void; onMove: (offset: -1 | 1) => void; onAdd: (kind: WidgetKind) => void;
}) {
  const name = groupName(group, parent);
  const kind = parent ? "subsection" : "section";
  const Heading = parent ? "h4" : "h3";
  return <div className="date-group-header">
    <Heading>
      <button type="button" className="date-group-name" id={prefix + group.id} aria-controls={prefix + "inspector"}
        aria-label={`Edit ${kind} ${name}`} aria-pressed={selected}
        aria-disabled={locked || undefined} onClick={onInspect}>
        {name}
      </button>
    </Heading>
    <MoveControls name={name} index={index} count={count} disabled={disabled} onMove={onMove} />
    <DateAddMenu name={name} id={prefix + "add:" + group.id} disabled={disabled} onAdd={onAdd} />
  </div>;
}
