import { useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import type { useLoad } from "#platform/web";
import {
  allowsCommunityMembers, allowsSelectedMembers, profileChoiceSelectionSchema, profileDateFormatSchema, profileDateSharingSchema, profileTextFormatSchema,
} from "#profile-dates/contracts";
import type { RequiredProfileCounts } from "#profile-dates/contracts";
import { Button, Field } from "@folkstead/ui/controls";
import { Icon } from "@folkstead/ui/icons";
import { removeSection, removeSubsection, sectionReceiver, updateSection } from "./profile-date-layout";
import type { DateField, DateLayout, DateSection, DateSubsection, SettingsField } from "./profile-date-layout";
import { widgetIcons, widgetLabels } from "./profile-date-drag";
import { ChoiceOptionsEditor, optionsError } from "./choice-options-editor";
import type { ChoiceOptionDraft } from "./choice-options-editor";
import {
  choiceSelectionHints, choiceSelectionLabels, choiceSelectionOptions, dateFormatLabels, dateSharingLabels, MoveFieldTo, SectionIconPicker,
  textFormatLabels, textLimitLabels,
} from "./profile-date-settings-controls";
import { groupName } from "./profile-date-structure";
import type { PendingField } from "./profile-date-structure";

export type SettingsDestination = { id: string; name: string; fieldIds: string[] };
export type RequiredCounts = ReturnType<typeof useLoad<RequiredProfileCounts>>;

function requiredCount(missing: number | undefined) {
  if (missing === undefined) return "Save changes to count members.";
  if (missing === 0) return "Every member has completed this.";
  return missing === 1 ? "1 member hasn’t completed this." : `${missing.toLocaleString("en-US")} members haven’t completed this.`;
}

function sharingHint(sharing: DateField["sharing"], saved: DateField["sharing"] | undefined, noun: string) {
  if (sharing === "only-me") return "Saving Only Me clears existing sharing choices for this field.";
  const base = sharing === "selected-members" ? `Members can choose Only Me or pick specific members for this ${noun}.`
    : sharing === "member-chooses" ? `Members can choose Only Me or Community Members for this ${noun}.`
      : "Members can choose Only Me, pick specific members, or share with Community Members.";
  const removed = [
    saved && allowsSelectedMembers(saved) && !allowsSelectedMembers(sharing) ? " Saving this clears members’ Selected Members choices for this field." : "",
    saved && allowsCommunityMembers(saved) && !allowsCommunityMembers(sharing) ? " Saving this clears members’ Community Members choices for this field." : "",
  ].join("");
  return base + removed;
}

export function FieldInspector({
  prefix, pending, selectedField, fieldContainer, creationContainerName, savedField, showErrors, counted, counts, destinations,
  onPendingChange, onChangeField, onChangeSharing, onChangeOptions, onAdd, onCancel, onMoveField, onArchive, locked, pendingSave, messages, actions,
}: {
  prefix: string; pending: PendingField | undefined; selectedField: SettingsField | undefined; fieldContainer: SettingsDestination | undefined;
  creationContainerName: string | undefined; savedField: SettingsField | undefined; showErrors: boolean; counted: boolean; counts: RequiredCounts;
  destinations: SettingsDestination[];
  onPendingChange: (pending: PendingField) => void;
  onChangeField: (id: string, update: { name?: string; helpText?: string; required?: boolean }) => void;
  onChangeSharing: (id: string, sharing: DateField["sharing"]) => void;
  onChangeOptions: (id: string, options: ChoiceOptionDraft[]) => void;
  onAdd: () => void; onCancel: () => void;
  onMoveField: (field: SettingsField, source: string, container: string) => void;
  onArchive: (field: SettingsField, container: string) => void;
  /** Edits in the popup are unsaved, so actions that change the saved layout wait until they are saved or discarded. */
  locked: boolean; pendingSave: boolean;
  /** Save errors, shown above the buttons. */
  messages: ReactNode;
  /** The Discard and Save buttons for an existing field. */
  actions: ReactNode;
}) {
  const newField = pending;
  const field = newField?.field ?? selectedField;
  if (!field) return null;
  const savedOptions = savedField?.type === "choice" ? savedField.options : [];
  const communityVisible = newField ? <div className="field">
    <span className="field-label">Sharing</span>
    <span>Community Visible</span>
    <span className="hint">Members see this before they enter anything. What they save appears on their profile for Community Members only after they confirm. Sharing is fixed when you add the field.</span>
  </div> : <p className="hint">Community Visible · Sharing fixed</p>;
  return <>
    <div className="date-inspector-heading">
      <span className="date-field-type" aria-hidden="true"><Icon name={widgetIcons[field.type]} size={18} /></span>
      <h3 id={prefix + "inspector-title"} className="date-inspector-title">{newField ? `Add ${widgetLabels[field.type]} Field` : `${widgetLabels[field.type]} Field`}</h3>
      <p className="hint">{newField ? creationContainerName : fieldContainer?.name}</p>
    </div>
    <Field label="Field name" error={showErrors && !field.name.trim() ? "Enter a field name." : undefined}
      controlProps={{ id: prefix + "inspect-name", value: field.name, maxLength: 60, required: true,
        onChange: (event) => {
          const name = event.target.value;
          if (newField) onPendingChange({ ...newField, field: { ...field, name } });
          else if (selectedField) onChangeField(selectedField.id, { name });
        } }} />
    <Field as="textarea" label="Help text (optional)" controlProps={{ value: field.helpText, maxLength: 300,
      onChange: (event) => {
        const helpText = event.target.value;
        if (newField) onPendingChange({ ...newField, field: { ...field, helpText } });
        else if (selectedField) onChangeField(selectedField.id, { helpText });
      } }} />
    <div className="stack-tight">
      <label className="check check-row">
        <input type="checkbox" checked={field.required} onChange={(event) => {
          const required = event.target.checked;
          if (newField) onPendingChange({ ...newField, field: { ...field, required } });
          else if (selectedField) onChangeField(selectedField.id, { required });
        }} />
        <span>Required</span>
      </label>
      <p className="hint">Members are asked to complete this field. They can still use the community without it, and sharing does not change.</p>
      {counted && field.required && selectedField && <p className="hint" role="status">{counts.state.status === "ready"
        ? requiredCount(counts.state.data.fields.find(({ fieldId }) => fieldId === selectedField.id)?.missing)
        : counts.state.status === "error" ? <>We couldn{"’"}t count members. <button type="button" className="date-text-button" onClick={counts.reload}>Try again</button></>
          : "Counting members…"}</p>}
    </div>
    {(field.type === "date" || field.type === "phone" || field.type === "email") && <Field as="select" label="Sharing options"
      hint={sharingHint(field.sharing, savedField && savedField.sharing !== "community-visible" ? savedField.sharing : undefined,
        field.type === "date" ? "date" : field.type === "phone" ? "number" : "email address")}
      controlProps={{
        value: field.sharing,
        onChange: (event) => {
          const sharing = profileDateSharingSchema.safeParse(event.target.value);
          if (!sharing.success) return;
          if (newField) onPendingChange({ ...newField, field: { ...field, sharing: sharing.data } });
          else if (selectedField) onChangeSharing(selectedField.id, sharing.data);
        },
        children: profileDateSharingSchema.options.map((value) => <option value={value} key={value}>{dateSharingLabels[value]}</option>),
      }} />}
    {field.type === "choice" && <>
      <ChoiceOptionsEditor selection={field.selection} options={field.options} saved={newField ? [] : savedOptions} addId={prefix + "inspect-options"}
        error={showErrors ? optionsError(field.options) : undefined}
        onChange={(options) => {
          if (newField) onPendingChange({ ...newField, field: { ...field, options } });
          else if (selectedField) onChangeOptions(selectedField.id, options);
        }} />
      {communityVisible}
    </>}
    {field.type === "text" && communityVisible}
    {field.type === "link" && <>
      {newField && <p className="hint">Members enter an https link. It appears on profiles as the website{"’"}s domain.</p>}
      {communityVisible}
    </>}
    {newField ? <>
      {field.type === "date" && <Field as="select" label="Date format" hint="Format is fixed when you add the field." controlProps={{
        value: field.format, onChange: (event) => {
          const format = profileDateFormatSchema.safeParse(event.target.value);
          if (format.success) onPendingChange({ ...newField, field: { ...field, format: format.data } });
        },
        children: profileDateFormatSchema.options.map((value) => <option value={value} key={value}>{dateFormatLabels[value]}</option>),
      }} />}
      {field.type === "text" && <Field as="select" label="Length" hint="Length is fixed when you add the field." controlProps={{
        value: field.format, onChange: (event) => {
          const format = profileTextFormatSchema.safeParse(event.target.value);
          if (format.success) onPendingChange({ ...newField, field: { ...field, format: format.data } });
        },
        children: profileTextFormatSchema.options.map((value) => (
          <option value={value} key={value}>{textFormatLabels[value]} {"—"} {textLimitLabels[value].toLowerCase()}</option>
        )),
      }} />}
      {field.type === "choice" && <Field as="select" label="Selection" hint="Selection is fixed when you add the field." controlProps={{
        value: field.selection, onChange: (event) => {
          const selection = profileChoiceSelectionSchema.safeParse(event.target.value);
          if (selection.success) onPendingChange({ ...newField, field: { ...field, selection: selection.data } });
        },
        children: choiceSelectionOptions.map((value) => (
          <option value={value} key={value}>{choiceSelectionLabels[value]} {"—"} {choiceSelectionHints[value]}</option>
        )),
      }} />}
      {messages}
      <div className="row dialog-actions">
        <Button type="button" className="date-compact-button" pending={pendingSave} onClick={onAdd}>Add field</Button>
        <Button type="button" variant="quiet" className="date-compact-button" onClick={onCancel}>Cancel</Button>
      </div>
    </> : selectedField && fieldContainer && <>
      {field.type === "date" && <p className="hint">{dateFormatLabels[field.format]} · Format fixed</p>}
      {field.type === "text" && <p className="hint">{textFormatLabels[field.format]} · Length fixed</p>}
      {field.type === "choice" && <p className="hint">{choiceSelectionLabels[field.selection]} selection · Selection fixed</p>}
      <MoveFieldTo key={selectedField.id} disabled={locked} destinations={destinations.filter(({ id }) => id !== fieldContainer.id)}
        onMove={(container) => onMoveField(selectedField, fieldContainer.id, container)} />
      {locked && <p className="hint">Save or discard your changes to move or archive this field.</p>}
      {messages}
      <div className="row spread dialog-actions">
        <button type="button" className="date-text-button date-remove" aria-label={`Archive ${field.name.trim()}`}
          disabled={locked || !field.name.trim()} onClick={() => onArchive(selectedField, fieldContainer.id)}>Archive</button>
        {actions}
      </div>
    </>}
  </>;
}

export function GroupInspector({ group, name: draftName, icon, parent, layout, prefix, showErrors, locked, messages, actions, onEdit, changeLayout, onAddSubsection, onRemoved }: {
  group: DateSubsection; name: string; icon: DateSection["icon"]; parent?: DateSection | undefined; layout: DateLayout; prefix: string; showErrors: boolean;
  locked: boolean; messages: ReactNode; actions: ReactNode;
  onEdit: (update: { name?: string; icon?: DateSection["icon"] }) => void;
  changeLayout: (update: (current: DateLayout) => DateLayout) => void;
  onAddSubsection: (section: DateSection) => void;
  onRemoved: (message: string, focusId: string) => void;
}) {
  const kind = parent ? "subsection" : "section";
  const name = groupName(group, parent);
  const label = parent ? "Subsection name" : "Section name";
  const section = parent ?? layout.sections.find(({ id }) => id === group.id);
  if (!section) return null;
  const receiver = parent ?? sectionReceiver(layout, section);
  const lastSection = !parent && layout.sections.length < 2;
  return <>
    <h3 id={prefix + "inspector-title"} className="date-inspector-title">{parent ? "Subsection" : "Section"}</h3>
    <Field label={label} error={showErrors && !draftName.trim() ? `Enter a ${kind} name.` : undefined}
      controlProps={{ id: prefix + "inspect-name", value: draftName, maxLength: 60, required: true, onChange: (event) => onEdit({ name: event.target.value }) }} />
    {!parent && <SectionIconPicker value={icon} onChange={(next) => onEdit({ icon: next })} />}
    {!parent && <div><Button type="button" variant="secondary" className="date-compact-button" disabled={locked} onClick={() => onAddSubsection(section)}>Add subsection</Button></div>}
    {locked && <p className="hint">Save or discard your changes to add or remove sections.</p>}
    {lastSection && <p className="hint" id={prefix + "last-section"}>A layout needs at least one section.</p>}
    {messages}
    <div className="row spread dialog-actions">
      <button type="button" className="date-text-button date-remove" aria-label={`Remove ${kind} ${name}`}
        disabled={locked || lastSection} aria-describedby={lastSection ? prefix + "last-section" : undefined} onClick={() => {
        changeLayout((current) => parent
          ? updateSection(current, parent.id, (item) => removeSubsection(item, group))
          : removeSection(current, section));
        onRemoved(`${name} removed. Its fields moved to ${receiver ? groupName(receiver) : "another section"}.`, receiver?.id ?? "");
      }}>Remove {kind}</button>
      {actions}
    </div>
  </>;
}

/** The buttons that close an inspector popup for an existing item: Discard drops the popup's edits, Save keeps and saves them. */
function EditActions({ pending, onDiscard, onSave }: { pending: boolean; onDiscard: () => void; onSave: () => void }) {
  return <div className="row">
    <Button type="button" variant="quiet" className="date-compact-button" onClick={onDiscard}>Discard</Button>
    <Button type="button" className="date-compact-button" pending={pending} onClick={onSave}>Save</Button>
  </div>;
}

/** Enter in a text box saves the popup instead of submitting the page's form behind it. */
export function saveOnEnter(save: () => void) {
  return (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Enter" || !(event.target instanceof HTMLInputElement) || event.target.type === "button") return;
    event.preventDefault();
    save();
  };
}

/**
 * Edits a copy of one saved field. Nothing reaches the page's draft until Save, which hands the edited copy to `onSave`; Discard
 * and closing the popup drop it. Render it with `key` set to the field's id so each field starts from its own copy.
 */
export function FieldEditor({ field, onSave, onDiscard, saving, validateNames, ...rest }: Omit<Parameters<typeof FieldInspector>[0],
  "pending" | "selectedField" | "creationContainerName" | "showErrors" | "onPendingChange" | "onChangeField" | "onChangeSharing" | "onChangeOptions" |
  "onAdd" | "onCancel" | "locked" | "pendingSave" | "actions"> & {
  field: SettingsField; onSave: (field: SettingsField) => void; onDiscard: () => void; saving: boolean; validateNames: boolean;
}) {
  const [copy, setCopy] = useState(field);
  const [attempted, setAttempted] = useState(false);
  const locked = JSON.stringify(copy) !== JSON.stringify(field);
  function save() {
    const problem = !copy.name.trim() || (copy.type === "choice" && optionsError(copy.options));
    if (problem) {
      setAttempted(true);
      document.getElementById(rest.prefix + (copy.name.trim() ? "inspect-options" : "inspect-name"))?.focus();
      return;
    }
    onSave(copy);
  }
  return <div className="form-stack" onKeyDown={saveOnEnter(save)}>
    <FieldInspector {...rest} pending={undefined} selectedField={copy} creationContainerName={undefined} showErrors={validateNames || attempted}
      locked={locked} pendingSave={saving}
      onPendingChange={() => undefined}
      onChangeField={(_id, update) => setCopy((current) => ({ ...current, ...update }))}
      onChangeSharing={(_id, sharing) => setCopy((current) => current.type === "date" || current.type === "phone" || current.type === "email"
        ? { ...current, sharing } : current)}
      onChangeOptions={(_id, options) => setCopy((current) => current.type === "choice" ? { ...current, options } : current)}
      onAdd={save} onCancel={onDiscard}
      actions={<EditActions pending={saving} onDiscard={onDiscard} onSave={save} />} />
  </div>;
}

/** Edits a copy of one section or subsection's name and icon, the same way {@link FieldEditor} edits a field. */
export function GroupEditor({ group, onSave, onDiscard, saving, validateNames, ...rest }: Omit<Parameters<typeof GroupInspector>[0],
  "name" | "icon" | "showErrors" | "locked" | "actions" | "onEdit"> & {
  onSave: (edit: { name: string; icon: DateSection["icon"] }) => void; onDiscard: () => void; saving: boolean; validateNames: boolean;
}) {
  const saved = { name: group.name, icon: rest.parent ? null : rest.layout.sections.find(({ id }) => id === group.id)?.icon ?? null };
  const [copy, setCopy] = useState(saved);
  const [attempted, setAttempted] = useState(false);
  const locked = copy.name !== saved.name || copy.icon !== saved.icon;
  function save() {
    if (!copy.name.trim()) {
      setAttempted(true);
      document.getElementById(rest.prefix + "inspect-name")?.focus();
      return;
    }
    onSave(copy);
  }
  return <div className="form-stack" onKeyDown={saveOnEnter(save)}>
    <GroupInspector {...rest} group={group} name={copy.name} icon={copy.icon} showErrors={validateNames || attempted} locked={locked}
      onEdit={(update) => setCopy((current) => ({ ...current, ...update }))}
      actions={<EditActions pending={saving} onDiscard={onDiscard} onSave={save} />} />
  </div>;
}
