import { useState } from "react";
import { Button, Field } from "../../../../../libs/ui/src/controls";
import type { ProfileDateFormat } from "../../../../../libs/contracts/src/profile-dates";
import type { DateField, DateLayout } from "./profile-date-layout";

export const dateFormatLabels: Record<ProfileDateFormat, string> = {
  "month-day": "Month and day",
  "full-date": "Full date",
};

export function MoveControls({ name, index, count, onMove }: { name: string; index: number; count: number; onMove: (offset: -1 | 1) => void }) {
  const up = `Move ${name} up`;
  const down = `Move ${name} down`;
  return <div className="date-move-controls">
    <button type="button" className="date-icon-button" title={up} aria-label={up}
      disabled={index === 0} onClick={() => onMove(-1)}><span aria-hidden="true">↑</span></button>
    <button type="button" className="date-icon-button" title={down} aria-label={down}
      disabled={index === count - 1} onClick={() => onMove(1)}><span aria-hidden="true">↓</span></button>
  </div>;
}

export function GroupActions({ name, onAdd, onRemove }: { name: string; onAdd?: () => void; onRemove: () => void }) {
  return <details className="date-group-actions">
    <summary className="date-icon-button" aria-label={`Actions for ${name}`} title={`Actions for ${name}`}>
      <span aria-hidden="true">⋯</span>
    </summary>
    <div className="date-group-menu">
      {onAdd && <button type="button" onClick={(event) => {
        const details = event.currentTarget.closest("details");
        if (details) details.open = false;
        onAdd();
      }}>Add subsection</button>}
      <button type="button" aria-label={`Remove ${onAdd ? "section" : "subsection"} ${name}`} onClick={onRemove}>
        Remove {onAdd ? "section" : "subsection"}
      </button>
    </div>
  </details>;
}

export function MoveFieldTo({ destinations, onMove }: { destinations: { id: string; name: string }[]; onMove: (id: string) => void }) {
  const [chosen, setChosen] = useState("");
  const destination = destinations.find(({ id }) => id === chosen);
  if (!destinations.length) return null;
  return <div className="date-move-field">
    <Field as="select" label="Move to" controlProps={{
      value: destination?.id ?? "", onChange: (event) => setChosen(event.target.value), children: <>
        <option value="">Choose a location</option>
        {destinations.map(({ id, name }) => <option value={id} key={id}>{name}</option>)}
      </>,
    }} />
    <Button type="button" variant="secondary" disabled={!destination} onClick={() => {
      if (destination) onMove(destination.id);
    }}>Move</Button>
  </div>;
}

export function SettingsPreview({ layout, definitions }: { layout: DateLayout; definitions: Map<string, DateField> }) {
  function dates(ids: string[]) {
    return <dl className="date-preview-list">
      {ids.map((id) => {
        const field = definitions.get(id);
        if (!field) return null;
        return <div key={id}>
          <dt>{field.name.trim() || "Untitled date"}</dt>
          <dd className="hint">
            {dateFormatLabels[field.format]}
            {field.helpText.trim() && <p>{field.helpText}</p>}
          </dd>
        </div>;
      })}
    </dl>;
  }

  return <aside className="date-preview" aria-label="Sample member view">
    <h2>Sample member view</h2>
    <p className="hint">Dates are optional and private unless a member chooses to share them.</p>
    {layout.fieldIds.length > 0 && dates(layout.fieldIds)}
    {layout.sections.map((section) => <section key={section.id}>
      <h3>{section.name.trim() || "Untitled section"}</h3>
      {section.fieldIds.length > 0 && dates(section.fieldIds)}
      {section.subsections.map((subsection) => <section key={subsection.id}>
        <h4>{subsection.name.trim() || "Untitled subsection"}</h4>
        {subsection.fieldIds.length > 0 && dates(subsection.fieldIds)}
      </section>)}
    </section>)}
    {!layout.fieldIds.length && !layout.sections.length && <p className="hint">Add a date to see it here.</p>}
  </aside>;
}
