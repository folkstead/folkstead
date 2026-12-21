import { useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { allowsCommunityMembers, allowsSelectedMembers, formatProfilePhone } from "#profile-dates/contracts";
import type { SelfProfileDates } from "#profile-dates/contracts";
import { Button, Chip, InlineError } from "@folkstead/ui/controls";
import { Icon } from "@folkstead/ui/icons";
import { ProfileDateValue } from "./member-profile-layout";
import { describeRecipients } from "./recipient-picker";
import type { Recipient } from "./recipient-picker";

type Field = SelfProfileDates["fields"][number];
const labels = { "only-me": "Only me", selected: "Selected members", community: "Community members" };
export type Audience = keyof typeof labels;

function savedValue(field: Field) {
  if (field.type === "choice") {
    return field.options.filter(({ id }) => field.selectedOptionIds.includes(id)).map(({ label }) => label).join(", ");
  }
  if (!field.value) return null;
  if (field.type === "date") return <ProfileDateValue format={field.format} value={field.value} />;
  return field.type === "phone" ? formatProfilePhone(field.value) : field.value;
}

export interface RowState {
  expanded: boolean;
  busy: boolean;
  needsRefresh: boolean;
  refreshing: boolean;
  pending: "PUT" | "DELETE" | undefined;
  stale: boolean;
  policyChanged: boolean;
  error: string | undefined;
  onToggle: () => void;
  onDiscard: () => void;
  onClear: () => void;
  onRefresh: (() => void) | undefined;
}

export function ProfileFieldRow({ field, row, dirty, complete, audience, recipients = [], onAudience, onKeep, onSave,
  children, picker, chat, invalid }: {
  field: Field;
  row: RowState;
  dirty: boolean;
  complete: boolean;
  audience: Audience;
  recipients?: Recipient[];
  onAudience: (value: Audience) => void;
  onKeep: () => void;
  onSave: () => void;
  children: ReactNode;
  picker?: ReactNode;
  chat?: boolean | undefined;
  invalid?: boolean;
}) {
  const id = useId();
  const [clearVersion, setClearVersion] = useState<number>();
  const clearing = clearVersion === field.version && !row.stale;
  const clearButton = useRef<HTMLButtonElement>(null);
  const saved = savedValue(field);
  const savedRecipients = "recipients" in field ? field.recipients : [];
  const shared = field.shared || savedRecipients.length > 0;
  const savedLabel = field.shared ? labels.community : savedRecipients.length ? describeRecipients(savedRecipients) : labels["only-me"];
  const selected = allowsSelectedMembers(field.sharing);
  const community = allowsCommunityMembers(field.sharing);
  const restricted = field.sharing !== "community-visible" && !(selected && community);
  const blocked = row.busy || row.stale;
  const missing = audience === "selected" && !recipients.length;
  const unsaved = "Unsaved → " + (!complete ? "Incomplete" : audience === "selected" ? describeRecipients(recipients) : labels[audience]);
  const saveLabel = audience === "community" ? "Save and share" : audience === "selected" ? "Save for selected members"
    : shared ? "Save and hide" : field.sharing === "community-visible" ? "Save draft" : "Save privately";
  const canSave = !row.needsRefresh && !blocked && complete && dirty && !missing;
  const warn = "A milestone post can reveal your date even if you save it privately. Existing posts stay in Chat.";
  const review = row.stale || row.error || invalid;
  const option = (value: Audience) => <label className="check check-row">
    <input type="radio" name={id} value={value} checked={audience === value} disabled={blocked || !complete}
      onChange={() => onAudience(value)} />
    <span>{labels[value]}</span>
  </label>;

  return <form aria-label={field.name} className="profile-field" noValidate data-release-editing={dirty || row.pending || undefined}
    onChange={() => setClearVersion(undefined)}
    onSubmit={(event) => {
      event.preventDefault();
      if (canSave && !clearing) onSave();
    }}>
    <button className="profile-toggle" type="button" id={"toggle-" + field.id} aria-expanded={row.expanded} aria-controls={id}
      onClick={() => { setClearVersion(undefined); row.onToggle(); }}>
      <span className="row">{field.name}{field.required && <Chip>Required</Chip>}</span>
      {!row.expanded && <span className="profile-preview">{saved || "Not added"}</span>}
      <span className="profile-audience">
        <Icon name={shared ? "users" : "shield"} size={16} />
        {saved ? "Saved · " + savedLabel : "Only me by default"}{chat !== undefined && (chat ? " · Chat on" : " · Chat off")}
      </span>
      {!row.expanded && (dirty || review) && <span className="profile-pending">{review ? "Review needed" : unsaved}</span>}
      {!row.expanded && dirty && chat && <span className="hint">{warn}</span>}
    </button>
    <div hidden={!row.expanded} id={id}>
      <div className="form-stack profile-edit">
        {saved && <div><p className="profile-label">Saved value</p><p className="profile-text">{saved}</p></div>}
        {children}
        {restricted && <p className="hint">{!selected && !community ? "The owner keeps this field private. Only you can see the saved value."
          : selected ? "The owner allows sharing only with selected members." : "The owner allows only private or community sharing."}</p>}
        {row.stale ? <div className="stack-tight">
          <InlineError>{row.policyChanged ? "The owner changed the profile settings." : "The saved details changed."}
            {" "}{saved ? "Review the latest saved value above." : "There is no saved value."}
            {" "}{!selected && !community ? "Keep your edits to save privately, or discard them." : "Keep your edits and choose the audience again, or discard them."}</InlineError>
          <Button type="button" variant="secondary" disabled={row.busy} onClick={onKeep}>Use latest version with my draft</Button>
        </div> : <>
          {selected || community ? <fieldset className="profile-visibility">
            <legend className="profile-label">Who can see this after saving?</legend>
            {option("only-me")}{selected && option("selected")}{community && option("community")}
          </fieldset> : <strong>Only me</strong>}
          {audience === "selected" && picker}
          {dirty && <div className="profile-note" aria-live="polite">
            <strong>{unsaved}</strong>
            {missing && <p>Choose at least one member or select Only me.</p>}
            {shared && audience === "only-me" && <p>Saving privately hides the old value from {savedLabel}. Choose an audience again to share the edit.</p>}
          </div>}
        </>}
        <InlineError>{row.error}</InlineError>
        {row.onRefresh && <Button type="button" variant="secondary" pending={row.refreshing} disabled={!!row.pending} onClick={row.onRefresh}>Refresh</Button>}
        {chat && <div className="profile-note" id={id + "-warning"}><strong>Chat celebrations are on.</strong><p>{warn}</p></div>}
        {clearing && saved && !row.stale ? <div className="stack-tight">
          <strong>Clear {field.name}?</strong>
          <p className="hint">This removes the saved value and any edits to this field.{field.required && " Your community will still ask for it."}
            {chat !== undefined && " Your Chat consent stays the same and existing posts remain."}</p>
          <div className="row">
            <Button type="button" variant="danger" autoFocus disabled={blocked || row.needsRefresh} pending={row.pending === "DELETE"} onClick={row.onClear}>Clear value</Button>
            <Button type="button" variant="quiet" disabled={!!row.pending} onClick={() => {
              setClearVersion(undefined);
              requestAnimationFrame(() => clearButton.current?.focus());
            }}>Cancel</Button>
          </div>
        </div> : <div className="row">
          <Button type="submit" disabled={!canSave} pending={row.pending === "PUT"}
            aria-describedby={chat ? id + "-warning" : undefined}>{saveLabel}</Button>
          {(dirty || row.stale) && <Button type="button" variant="quiet" disabled={row.busy} onClick={row.onDiscard}>Discard</Button>}
          {saved && <Button type="button" ref={clearButton} variant="quiet" disabled={blocked || row.needsRefresh} onClick={() => setClearVersion(field.version)}>Clear</Button>}
        </div>}
      </div>
    </div>
  </form>;
}
