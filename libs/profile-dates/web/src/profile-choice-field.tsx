import { useId } from "react";
import type { ReactNode } from "react";
import type { SelfProfileDates } from "#profile-dates/contracts";
import { Button, Chip } from "@folkstead/ui/controls";

export type ChoiceEntry = Extract<SelfProfileDates["fields"][number], { type: "choice" }>;

/** A member's unsaved picks for one Choice field, with the revision and version they were made against. */
export interface ChoiceDraft {
  revision: number;
  version: number;
  optionIds: string[];
  confirmed: boolean;
}

const list = new Intl.ListFormat("en", { style: "long", type: "conjunction" });

export function sameChoices(a: string[], b: string[]) {
  return a.length === b.length && a.every((id) => b.includes(id));
}

export function savedChoice(field: ChoiceEntry, revision: number): ChoiceDraft {
  return { revision, version: field.version, optionIds: field.selectedOptionIds, confirmed: field.shared };
}

/** Presentational: the parent editor owns drafts, saving, and conflicts. */
export function ProfileChoiceField({ field, communityName, draft, base, stale, blocked, busy, pending, error, onChange, onSave, onClear }: {
  field: ChoiceEntry;
  communityName: string;
  draft: ChoiceDraft;
  base: ChoiceDraft;
  stale: boolean;
  blocked: boolean;
  busy: boolean;
  pending: "PUT" | "DELETE" | undefined;
  error: ReactNode;
  onChange: (next: ChoiceDraft) => void;
  onSave: () => void;
  onClear: () => void;
}) {
  const id = useId();
  const single = field.selection === "single";
  const noun = single ? "choice" : "choices";
  const audienceId = id + "-audience";
  const confirmHintId = id + "-confirm";
  const labelOf = (ids: string[]) => field.options.filter((option) => ids.includes(option.id)).map(({ label }) => label);
  const picked = labelOf(draft.optionIds);
  const changed = !sameChoices(draft.optionIds, base.optionIds);
  const dirty = changed || draft.confirmed !== base.confirmed;
  const hasSaved = base.optionIds.length > 0;
  const confirmHint = draft.confirmed ? `Members of ${communityName} will see: ${list.format(picked)}.`
    : base.confirmed && changed ? single ? "Your choice changed. Check this again to keep showing it." : "Your choices changed. Check this again to keep showing them."
      : "Leave this unchecked to save a draft only you can see.";
  return <form aria-label={field.name} className="form-stack profile-field" noValidate
    data-release-editing={dirty || pending || undefined}
    onSubmit={(event) => {
      event.preventDefault();
      if (!blocked && dirty && draft.optionIds.length > 0) onSave();
    }}>
    <fieldset className="theme-field" aria-describedby={audienceId} disabled={pending !== undefined}>
      <legend>{field.name}</legend>
      <div className="profile-choice-controls">
        <p className="hint" id={audienceId}><Chip>Community Visible</Chip> Community Members can see {single ? "this choice" : "these choices"} once you confirm below.</p>
        {field.helpText && <p className="hint">{field.helpText}</p>}
        <ul className="choice-list choice-checks">
          {field.options.map((option) => <li key={option.id}>
            <label className="check check-row">
              {single
                ? <input type="radio" name={id + "-pick"} checked={draft.optionIds.includes(option.id)} disabled={blocked}
                  onChange={() => onChange({ ...draft, confirmed: false, optionIds: [option.id] })} />
                : <input type="checkbox" checked={draft.optionIds.includes(option.id)} disabled={blocked}
                  onChange={(event) => onChange({
                    ...draft, confirmed: false,
                    optionIds: event.target.checked ? [...draft.optionIds, option.id] : draft.optionIds.filter((item) => item !== option.id),
                  })} />}
              <span>{option.label}</span>
            </label>
          </li>)}
        </ul>
        <div className="stack-tight">
          <label className="check check-row">
            <input type="checkbox" checked={draft.confirmed} aria-describedby={confirmHintId}
              disabled={blocked || draft.optionIds.length === 0}
              onChange={(event) => onChange({ ...draft, confirmed: event.target.checked })} />
            <span>Show {single ? "this choice" : "these choices"} on my profile for members of {communityName}</span>
          </label>
          <p className="hint" id={confirmHintId}>{confirmHint}</p>
        </div>
      </div>
    </fieldset>
    {!stale && hasSaved && (base.confirmed
      ? <p><Chip tone="success">Shown on your profile</Chip></p>
      : <p><Chip>Draft</Chip> <span className="hint">Saved as a draft. Not shown on your profile yet.</span></p>)}
    {stale && <div className="stack-tight">
      <p className="hint">
        {hasSaved ? `Latest saved ${noun} · ${list.format(labelOf(base.optionIds))} · ${base.confirmed ? "Shown on your profile" : "Draft"}`
          : single ? "There is no saved choice." : "There are no saved choices."}
      </p>
      <div><Button type="button" variant="secondary" disabled={busy}
        onClick={() => onChange({
          ...base, optionIds: draft.optionIds.filter((optionId) => field.options.some((option) => option.id === optionId)), confirmed: false,
        })}>Use latest version with my draft</Button></div>
    </div>}
    {error}
    <div className="row">
      <Button type="submit" pending={pending === "PUT"} disabled={blocked || !dirty || draft.optionIds.length === 0}>Save {field.name}</Button>
      {hasSaved && <Button type="button" variant="quiet" pending={pending === "DELETE"} disabled={blocked} onClick={onClear}>Clear {field.name}</Button>}
    </div>
  </form>;
}
