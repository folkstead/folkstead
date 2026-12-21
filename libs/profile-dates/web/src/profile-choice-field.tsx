import { useId } from "react";
import type { SelfProfileDates } from "#profile-dates/contracts";
import { ProfileFieldRow } from "./profile-field-row";
import type { RowState } from "./profile-field-row";

export type ChoiceEntry = Extract<SelfProfileDates["fields"][number], { type: "choice" }>;

/** A member's unsaved picks for one Choice field, with the revision and version they were made against. */
export interface ChoiceDraft {
  revision: number;
  version: number;
  baseIds: string[];
  optionIds: string[];
  confirmed: boolean;
}

export function sameChoices(a: string[], b: string[]) {
  return a.length === b.length && a.every((id) => b.includes(id));
}

export function savedChoice(field: ChoiceEntry, revision: number): ChoiceDraft {
  return { revision, version: field.version, baseIds: field.selectedOptionIds, optionIds: field.selectedOptionIds, confirmed: field.shared };
}

/** Presentational: the parent editor owns drafts, saving, and conflicts. */
export function ProfileChoiceField({ field, row, draft, base, onChange, onSave }: {
  field: ChoiceEntry;
  row: RowState;
  draft: ChoiceDraft;
  base: ChoiceDraft;
  onChange: (next: ChoiceDraft) => void;
  onSave: () => void;
}) {
  const id = useId();
  const single = field.selection === "single";
  const dirty = !sameChoices(draft.optionIds, base.optionIds) || draft.confirmed !== base.confirmed;
  return <ProfileFieldRow field={field} row={row} dirty={dirty} complete={draft.optionIds.length > 0}
    audience={draft.confirmed ? "community" : "only-me"} onAudience={(value) => onChange({ ...draft, confirmed: value === "community" })}
    onKeep={() => onChange({
      ...base, confirmed: false, optionIds: sameChoices(draft.optionIds, draft.baseIds) ? base.optionIds
        : draft.optionIds.filter((optionId) => field.options.some((option) => option.id === optionId)),
    })} onSave={onSave}>
    <fieldset className="theme-field" aria-describedby={"toggle-" + field.id} disabled={row.busy || row.stale}>
      <legend>{field.name}</legend>
      <div className="profile-choice-controls">
        {field.helpText && <p className="hint">{field.helpText}</p>}
        <ul className="choice-list choice-checks">
          {field.options.map((option) => <li key={option.id}>
            <label className="check check-row">
              {single
                ? <input type="radio" name={id + "-pick"} checked={draft.optionIds.includes(option.id)}
                  onChange={() => onChange({ ...draft, confirmed: false, optionIds: [option.id] })} />
                : <input type="checkbox" checked={draft.optionIds.includes(option.id)}
                  onChange={(event) => onChange({
                    ...draft, confirmed: false,
                    optionIds: event.target.checked ? [...draft.optionIds, option.id] : draft.optionIds.filter((item) => item !== option.id),
                  })} />}
              <span>{option.label}</span>
            </label>
          </li>)}
        </ul>
      </div>
    </fieldset>
  </ProfileFieldRow>;
}
