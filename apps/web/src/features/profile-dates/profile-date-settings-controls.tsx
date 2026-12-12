import { useId, useState } from "react";
import { Button, Field } from "../../../../../libs/ui/src/controls";
import { Icon } from "../../../../../libs/ui/src/icons";
import { profileSectionIcons } from "../../../../../libs/contracts/src/profile-dates";
import type { ProfileDateFormat, ProfileSectionIcon } from "../../../../../libs/contracts/src/profile-dates";
import type { DateField, DateLayout, SettingsField } from "./profile-date-layout";

function GlyphIcon({ path }: { path: string }) {
  return <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>;
}

export function PlusIcon() {
  return <GlyphIcon path="M8 3v10M3 8h10" />;
}

export const dateFormatLabels: Record<ProfileDateFormat, string> = {
  "month-day": "Month and day",
  "full-date": "Full date",
};

/** The row detail for any field, shown on the canvas and in the sample member view. */
export function fieldDetail(field: SettingsField) {
  return field.type === "date" ? `${dateFormatLabels[field.format]} · ${dateSharingLabels[field.sharing]}` : "Choice · Community Visible";
}

export const dateSharingLabels: Record<DateField["sharing"], string> = {
  "only-me": "Only Me",
  "selected-members": "Only Me or Selected Members",
  "member-chooses": "Only Me or Community Members",
  "selected-or-community": "Only Me, Selected Members, or Community Members",
};

const sectionIconLabels: Record<ProfileSectionIcon, string> = {
  calendar: "Calendar", cake: "Cake", heart: "Heart", star: "Star", gift: "Gift", home: "Home", users: "People",
  "graduation-cap": "Graduation cap", briefcase: "Briefcase", plane: "Plane", sparkles: "Sparkles", leaf: "Leaf",
  flag: "Flag", "paw-print": "Paw print", trophy: "Trophy", info: "Information",
};

/** The icon shown beside a section name on member profiles. A section with none chosen shows the calendar. */
export function SectionIconPicker({ value, onChange }: { value: ProfileSectionIcon | null; onChange: (icon: ProfileSectionIcon) => void }) {
  const labelId = useId();
  const hintId = useId();
  const current = value ?? "calendar";
  return <div className="field">
    <span className="field-label" id={labelId}>Icon</span>
    <div className="icon-picker" role="group" aria-labelledby={labelId} aria-describedby={hintId}>
      {profileSectionIcons.map((icon) => <button type="button" key={icon} aria-label={sectionIconLabels[icon]} title={sectionIconLabels[icon]}
        aria-pressed={icon === current} onClick={() => {
          if (icon !== current) onChange(icon);
        }}><Icon name={icon} /></button>)}
    </div>
    <span className="hint" id={hintId}>Shown beside the section name on member profiles.</span>
  </div>;
}

export function MoveControls({ name, index, count, disabled, onMove }: {
  name: string; index: number; count: number; disabled: boolean; onMove: (offset: -1 | 1) => void;
}) {
  const up = `Move ${name} up`;
  const down = `Move ${name} down`;
  return <div className="date-move-controls">
    <button type="button" className="date-icon-button" title={up} aria-label={up}
      disabled={disabled || index === 0} onClick={() => onMove(-1)}><GlyphIcon path="M8 13V3M3.5 7.5 8 3l4.5 4.5" /></button>
    <button type="button" className="date-icon-button" title={down} aria-label={down}
      disabled={disabled || index === count - 1} onClick={() => onMove(1)}><GlyphIcon path="M8 3v10M3.5 8.5 8 13l4.5-4.5" /></button>
  </div>;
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

export function SettingsPreview({ layout, definitions }: { layout: DateLayout; definitions: Map<string, SettingsField> }) {
  function dates(ids: string[]) {
    return <dl className="date-preview-list">
      {ids.map((id) => {
        const field = definitions.get(id);
        if (!field) return null;
        return <div key={id}>
          <dt>{field.name.trim() || `Untitled ${field.type}`}</dt>
          <dd className="hint">
            {fieldDetail(field)}
            {field.helpText.trim() && <p>{field.helpText}</p>}
            {field.type === "choice" && <p>Options members can pick: {field.options.map(({ label }) => label.trim() || "Untitled option").join(", ")}</p>}
          </dd>
        </div>;
      })}
    </dl>;
  }

  return <aside className="preview date-preview" aria-label="Sample Member View">
    <h2>Sample Member View</h2>
    <p className="hint">Fields are optional. Members choose what to share.</p>
    {layout.sections.map((section) => <section key={section.id}>
      <h3>{section.name.trim() || "Untitled section"}</h3>
      {section.fieldIds.length > 0 && dates(section.fieldIds)}
      {section.subsections.map((subsection) => <section key={subsection.id}>
        <h4>{subsection.name.trim() || "Untitled subsection"}</h4>
        {subsection.fieldIds.length > 0 && dates(subsection.fieldIds)}
      </section>)}
    </section>)}
    {!layout.sections.some(({ fieldIds, subsections }) => fieldIds.length > 0 || subsections.some((item) => item.fieldIds.length > 0)) && <p className="hint">Add a field to see it here.</p>}
  </aside>;
}
