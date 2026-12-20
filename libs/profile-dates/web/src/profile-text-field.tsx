import { useId } from "react";
import { normalizeProfileLink, normalizeProfileText, profileLinkLimit, profileLinkSchema, profileTextLimits, profileTextValueSchema } from "#profile-dates/contracts";
import type { SelfProfileDates } from "#profile-dates/contracts";
import { InlineError, Input, Textarea } from "@folkstead/ui/controls";

import { ProfileFieldRow } from "./profile-field-row";
import type { RowState } from "./profile-field-row";

type Entry = SelfProfileDates["fields"][number];
export type ValueEntry = Extract<Entry, { type: "text" | "link" }>;

/** A member's unsaved Text or Link value, with the revision and version it was typed against. */
export interface ValueDraft {
  revision: number;
  version: number;
  /** The saved value when the draft started, so "use latest" can tell an edited draft from an untouched one. */
  baseValue: string;
  value: string;
  confirmed: boolean;
}

export function savedValue(field: ValueEntry, revision: number): ValueDraft {
  const value = field.value ?? "";
  return { revision, version: field.version, baseValue: value, value, confirmed: field.shared };
}

/** What the server would store for a typed value, so whitespace and a missing `https://` are not changes. */
function comparable(field: ValueEntry, raw: string) {
  return field.type === "text" ? normalizeProfileText(field.format, raw) : normalizeProfileLink(raw) ?? raw.trim();
}

/** The value to send, or the message the server would answer with. */
function check(field: ValueEntry, raw: string): { value: string } | { message: string } {
  const result = field.type === "text" ? profileTextValueSchema(field.format).safeParse(raw) : profileLinkSchema.safeParse(raw);
  return result.success ? { value: result.data } : { message: result.error.issues[0]?.message ?? "Enter a valid value." };
}

/** Presentational: the parent editor owns drafts, saving, and conflicts. */
export function ProfileValueField({ field, row, draft, base, error, onChange, onSave, onInvalid }: {
  field: ValueEntry;
  row: RowState;
  draft: ValueDraft;
  base: ValueDraft;
  error: string | undefined;
  onChange: (next: ValueDraft) => void;
  onSave: (value: string) => void;
  onInvalid: (message: string) => void;
}) {
  const id = useId();
  const inputId = id + "-input";
  const helpId = id + "-help";
  const countId = id + "-count";
  const errorId = id + "-error";
  const current = comparable(field, draft.value);
  const saved = comparable(field, base.value);
  const changed = current !== saved;
  const dirty = changed || draft.confirmed !== base.confirmed;
  const hasValue = current !== "";
  const limit = field.type === "text" ? profileTextLimits[field.format] : undefined;
  const describedBy = ["toggle-" + field.id, field.helpText ? helpId : "", limit ? countId : "", error ? errorId : ""].filter(Boolean).join(" ");
  const common = { id: inputId, value: draft.value, disabled: row.busy, "aria-describedby": describedBy, "aria-invalid": error ? true : undefined };
  // Editing the value clears the confirmation; whitespace the server would trim is not an edit.
  const edit = (value: string) => onChange({ ...draft, value, confirmed: comparable(field, value) === current ? draft.confirmed : false });
  return <ProfileFieldRow field={field} row={row} dirty={dirty} complete={hasValue} invalid={!!error}
    audience={draft.confirmed ? "community" : "only-me"} onAudience={(value) => onChange({ ...draft, confirmed: value === "community" })}
    onKeep={() => onChange({ ...base, value: draft.value === draft.baseValue ? base.value : draft.value, confirmed: false })}
    onSave={() => {
      const result = check(field, draft.value);
      if ("message" in result) onInvalid(result.message);
      else onSave(result.value);
    }}>
    <div className="field">
      <label htmlFor={inputId}>{field.name}</label>
      {field.helpText && <p className="hint" id={helpId}>{field.helpText}</p>}
      {field.type === "text" && field.format === "multiline"
        ? <Textarea rows={4} maxLength={profileTextLimits.multiline} {...common} onChange={(event) => edit(event.target.value)} />
        : field.type === "text"
          ? <Input type="text" maxLength={profileTextLimits.short} {...common} onChange={(event) => edit(event.target.value)} />
          : <Input type="url" inputMode="url" autoComplete="url" maxLength={profileLinkLimit} {...common} onChange={(event) => edit(event.target.value)} />}
      {limit && <span className="hint" id={countId}>{current.length} / {limit.toLocaleString("en-US")}</span>}
      <InlineError id={errorId}>{error}</InlineError>
    </div>
  </ProfileFieldRow>;
}
