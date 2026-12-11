import { useState } from "react";
import { Button, Field } from "../../../../../libs/ui/src/controls";
import type { ProfileDateFormat } from "../../../../../libs/contracts/src/profile-dates";
import type { DateField, DateLayout } from "./profile-date-layout";

export const dateFormatLabels: Record<ProfileDateFormat, string> = {
  "month-day": "Month and day",
  "full-date": "Full date",
};

export function MoveControls({ index, count, onMove }: { index: number; count: number; onMove: (offset: -1 | 1) => void }) {
  return <div className="row">
    <Button type="button" variant="secondary" disabled={index === 0} onClick={() => onMove(-1)}>Move up</Button>
    <Button type="button" variant="secondary" disabled={index === count - 1} onClick={() => onMove(1)}>Move down</Button>
  </div>;
}

export function MoveFieldTo({ destinations, onMove }: { destinations: { id: string; name: string }[]; onMove: (id: string) => void }) {
  const [chosen, setChosen] = useState("");
  const destination = destinations.find(({ id }) => id === chosen);
  if (!destinations.length) return null;
  return <div className="row items-end">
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
    return <dl className="stack">
      {ids.map((id) => {
        const field = definitions.get(id);
        if (!field) return null;
        return <div className="stack-tight" key={id}>
          <dt className="font-semibold break-words">{field.name.trim() || "Untitled date"}</dt>
          <dd className="hint break-words">
            {dateFormatLabels[field.format]} · Optional · Only me
            {field.helpText.trim() && <p>{field.helpText}</p>}
          </dd>
        </div>;
      })}
    </dl>;
  }

  return <aside className="preview stack" aria-label="Sample member view">
    <h2>Sample member view</h2>
    <p className="hint">Dates are optional and private unless a member chooses to share them.</p>
    {layout.fieldIds.length > 0 && dates(layout.fieldIds)}
    {layout.sections.map((section) => <section className="panel stack min-w-0" key={section.id}>
      <h3 className="font-semibold break-words">{section.name.trim() || "Untitled section"}</h3>
      {section.fieldIds.length > 0 && dates(section.fieldIds)}
      {section.subsections.map((subsection) => <section className="stack-tight" key={subsection.id}>
        <h4 className="font-semibold break-words">{subsection.name.trim() || "Untitled subsection"}</h4>
        {subsection.fieldIds.length > 0 && dates(subsection.fieldIds)}
      </section>)}
    </section>)}
    {!layout.fieldIds.length && !layout.sections.length && <p className="hint">Add a date to see it here.</p>}
  </aside>;
}
