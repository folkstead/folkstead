import { useId, useState } from "react";
import { Button, Field, GlyphIcon } from "@folkstead/ui/controls";
import { Icon } from "@folkstead/ui/icons";
import { profileSectionIcons, profileTextLimits } from "#profile-dates/contracts";
import type { ProfileChoiceSelection, ProfileDateFormat, ProfileSectionIcon, ProfileTextFormat } from "#profile-dates/contracts";
import type { DateField, SettingsField } from "./profile-date-layout";

export function PlusIcon() {
  return <GlyphIcon path="M8 3v10M3 8h10" />;
}

export const dateFormatLabels: Record<ProfileDateFormat, string> = {
  "month-day": "Month and day",
  "full-date": "Full date",
};

export const textFormatLabels: Record<ProfileTextFormat, string> = { short: "Short", multiline: "Multiline" };
export const textLimitLabels: Record<ProfileTextFormat, string> = {
  short: `Up to ${profileTextLimits.short.toLocaleString("en-US")} characters`,
  multiline: `Up to ${profileTextLimits.multiline.toLocaleString("en-US")} characters`,
};
/** Multiple first: it is the default and what existing fields use. */
export const choiceSelectionOptions: ProfileChoiceSelection[] = ["multiple", "single"];
export const choiceSelectionLabels: Record<ProfileChoiceSelection, string> = { multiple: "Multiple", single: "Single" };
export const choiceSelectionHints: Record<ProfileChoiceSelection, string> = { multiple: "members pick any", single: "members pick one" };

/** The row detail for any field, shown on the canvas. */
export function fieldDetail(field: SettingsField) {
  return fieldKind(field) + (field.required ? " \u00b7 Required" : "");
}

function fieldKind(field: SettingsField) {
  switch (field.type) {
    case "date": return `${dateFormatLabels[field.format]} · ${dateSharingLabels[field.sharing]}`;
    case "text": return `${textFormatLabels[field.format]} text · Community Visible`;
    case "link": return "Link · Community Visible";
    case "choice": return `${field.selection === "single" ? "Single choice" : "Choice"} · Community Visible`;
    case "phone": return `Phone · ${dateSharingLabels[field.sharing]}`;
    case "email": return `Email · ${dateSharingLabels[field.sharing]}`;
  }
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

export function MoveFieldTo({ destinations, disabled, onMove }: { destinations: { id: string; name: string }[]; disabled?: boolean; onMove: (id: string) => void }) {
  const [chosen, setChosen] = useState("");
  const destination = destinations.find(({ id }) => id === chosen);
  if (!destinations.length) return null;
  return <div className="date-move-field">
    <Field as="select" label="Move to" controlProps={{
      value: destination?.id ?? "", disabled, onChange: (event) => setChosen(event.target.value), children: <>
        <option value="">Choose a location</option>
        {destinations.map(({ id, name }) => <option value={id} key={id}>{name}</option>)}
      </>,
    }} />
    <Button type="button" variant="secondary" disabled={disabled || !destination} onClick={() => {
      if (destination) onMove(destination.id);
    }}>Move</Button>
  </div>;
}
