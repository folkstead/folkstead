import { comparableOptionLabel, profileChoiceOptionLimit } from "@folkstead/contracts/profile-dates";
import type { ProfileChoiceSelection } from "@folkstead/contracts/profile-dates";
import { Button, Input } from "@folkstead/ui/controls";
import { moveBy } from "./profile-date-layout";
import { MoveControls } from "./profile-date-settings-controls";

export interface ChoiceOptionDraft {
  id: string;
  label: string;
}

/** The first problem with an option list, in the words shown to the owner. */
export function optionsError(options: ChoiceOptionDraft[]) {
  if (options.length === 0) return "Add at least one option.";
  if (options.some(({ label }) => !label.trim())) return "Enter a label for each option.";
  const distinct = new Set(options.map(({ label }) => comparableOptionLabel(label)));
  return distinct.size === options.length ? undefined : "Use a different label for each option.";
}

export const newOption = (): ChoiceOptionDraft => ({ id: crypto.randomUUID(), label: "" });

/** Edits a Choice field's options. `saved` holds the options members may already have picked. */
export function ChoiceOptionsEditor({ selection, options, saved, error, addId, onChange }: {
  selection: ProfileChoiceSelection;
  options: ChoiceOptionDraft[];
  saved: ChoiceOptionDraft[];
  error: string | undefined;
  addId: string;
  onChange: (options: ChoiceOptionDraft[]) => void;
}) {
  const full = options.length >= profileChoiceOptionLimit;
  const kept = new Set(options.map(({ id }) => id));
  const removed = saved.filter(({ id }) => !kept.has(id));
  return <fieldset className="choice-options">
    <legend>Options</legend>
    <p className="hint">{selection === "single" ? "Members pick one." : "Members can pick any that apply."} Rename an option only to fix its wording. For a different meaning, remove it and add a new one.</p>
    <ul className="choice-list">
      {options.map((option, index) => {
        const name = option.label.trim() || `option ${index + 1}`;
        return <li className="choice-option-row" key={option.id}>
          <Input aria-label={`Option ${index + 1}`} value={option.label} maxLength={60} aria-invalid={error ? true : undefined}
            onChange={(event) => onChange(options.map((item) => item.id === option.id ? { ...item, label: event.target.value } : item))} />
          <MoveControls name={name} index={index} count={options.length} disabled={false}
            onMove={(offset) => onChange(moveBy(options, index, offset))} />
          <button type="button" className="date-text-button date-remove" aria-label={`Remove ${name}`}
            onClick={() => onChange(options.filter((item) => item.id !== option.id))}>Remove</button>
        </li>;
      })}
    </ul>
    {removed.map(({ id, label }) => <p className="hint" key={id}>Saving removes {"“"}{label}{"”"} from members{"’"} profiles.</p>)}
    {error && <p className="error" role="alert">{error}</p>}
    <div>
      <Button type="button" variant="secondary" className="date-compact-button" id={addId} disabled={full}
        onClick={() => onChange([...options, newOption()])}>Add option</Button>
    </div>
    {full && <p className="hint">A field can have up to {profileChoiceOptionLimit} options.</p>}
  </fieldset>;
}
