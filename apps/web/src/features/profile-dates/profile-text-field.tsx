import { useId } from "react";
import { normalizeProfileLink, normalizeProfileText, profileLinkLimit, profileLinkSchema, profileTextLimits, profileTextValueSchema } from "../../../../../libs/contracts/src/profile-dates";
import type { SelfProfileDates } from "../../../../../libs/contracts/src/profile-dates";
import { Button, Chip, Input, Textarea } from "../../../../../libs/ui/src/controls";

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
export function ProfileValueField({ field, communityName, draft, base, stale, blocked, busy, pending, error, onChange, onSave, onInvalid, onClear }: {
  field: ValueEntry;
  communityName: string;
  draft: ValueDraft;
  base: ValueDraft;
  stale: boolean;
  blocked: boolean;
  busy: boolean;
  pending: "PUT" | "DELETE" | undefined;
  error: string | undefined;
  onChange: (next: ValueDraft) => void;
  onSave: (value: string) => void;
  onInvalid: (message: string) => void;
  onClear: () => void;
}) {
  const id = useId();
  const inputId = id + "-input";
  const audienceId = id + "-audience";
  const helpId = id + "-help";
  const countId = id + "-count";
  const errorId = id + "-error";
  const confirmHintId = id + "-confirm";
  const noun = field.type;
  const current = comparable(field, draft.value);
  const saved = comparable(field, base.value);
  const changed = current !== saved;
  const dirty = changed || draft.confirmed !== base.confirmed;
  const hasValue = current !== "";
  const hasSaved = saved !== "";
  const limit = field.type === "text" ? profileTextLimits[field.format] : undefined;
  const describedBy = [audienceId, field.helpText ? helpId : "", limit ? countId : "", error ? errorId : ""].filter(Boolean).join(" ");
  const confirmHint = draft.confirmed ? `Members of ${communityName} will see this ${noun}.`
    : base.confirmed && changed ? `Your ${noun} changed. Check this again to keep showing it.`
      : "Leave this unchecked to save a draft only you can see.";
  const common = { id: inputId, value: draft.value, disabled: pending !== undefined, "aria-describedby": describedBy, "aria-invalid": error ? true : undefined };
  // Editing the value clears the confirmation; whitespace the server would trim is not an edit.
  const edit = (value: string) => onChange({ ...draft, value, confirmed: comparable(field, value) === current ? draft.confirmed : false });
  return <form aria-label={field.name} className="form-stack profile-field" noValidate
    data-release-editing={dirty || pending || undefined}
    onSubmit={(event) => {
      event.preventDefault();
      if (blocked || !dirty || !hasValue) return;
      const result = check(field, draft.value);
      if ("message" in result) onInvalid(result.message);
      else onSave(result.value);
    }}>
    <div className="field">
      <label htmlFor={inputId}>{field.name}</label>
      <p className="hint" id={audienceId}><Chip>Community Visible</Chip> Community Members can see this {noun} once you confirm below.</p>
      {field.helpText && <p className="hint" id={helpId}>{field.helpText}</p>}
      {field.type === "text" && field.format === "multiline"
        ? <Textarea rows={4} maxLength={profileTextLimits.multiline} {...common} onChange={(event) => edit(event.target.value)} />
        : field.type === "text"
          ? <Input type="text" maxLength={profileTextLimits.short} {...common} onChange={(event) => edit(event.target.value)} />
          : <Input type="url" inputMode="url" autoComplete="url" maxLength={profileLinkLimit} {...common} onChange={(event) => edit(event.target.value)} />}
      {limit && <span className="hint" id={countId}>{current.length} / {limit.toLocaleString("en-US")}</span>}
      {error && <p className="error" id={errorId} role="alert">{error}</p>}
    </div>
    <label className="check check-row">
      <input type="checkbox" checked={draft.confirmed} aria-describedby={confirmHintId}
        disabled={blocked || !hasValue}
        onChange={(event) => onChange({ ...draft, confirmed: event.target.checked })} />
      <span>Show this {noun} on my profile for members of {communityName}</span>
    </label>
    <p className="hint" id={confirmHintId}>{confirmHint}</p>
    {!stale && hasSaved && (base.confirmed
      ? <p><Chip tone="success">Shown on your profile</Chip></p>
      : <p><Chip>Draft</Chip> <span className="hint">Saved as a draft. Not shown on your profile yet.</span></p>)}
    {stale && <div className="stack-tight">
      <p className="hint profile-text">
        {hasSaved ? `Latest saved ${noun} · ${saved} · ${base.confirmed ? "Shown on your profile" : "Draft"}` : `There is no saved ${noun}.`}
      </p>
      <div><Button type="button" variant="secondary" disabled={busy}
        onClick={() => onChange({ ...base, value: draft.value === draft.baseValue ? base.value : draft.value, confirmed: false })}>
        Use latest version with my draft</Button></div>
    </div>}
    <div className="row">
      <Button type="submit" pending={pending === "PUT"} disabled={blocked || !dirty || !hasValue}>Save {field.name}</Button>
      {hasSaved && <Button type="button" variant="quiet" pending={pending === "DELETE"} disabled={blocked} onClick={onClear}>Clear {field.name}</Button>}
    </div>
  </form>;
}
