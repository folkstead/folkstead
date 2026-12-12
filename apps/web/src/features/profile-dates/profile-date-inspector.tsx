import type { useLoad } from "#platform/web";
import {
  allowsCommunityMembers, allowsSelectedMembers, profileChoiceSelectionSchema, profileDateFormatSchema, profileDateSharingSchema, profileTextFormatSchema,
} from "@folkstead/contracts/profile-dates";
import type { RequiredProfileCounts } from "@folkstead/contracts/profile-dates";
import { Button, Field } from "@folkstead/ui/controls";
import { removeSection, removeSubsection, sectionReceiver, updateSection, updateSubsection } from "./profile-date-layout";
import type { DateField, DateLayout, DateSection, DateSubsection, SettingsField } from "./profile-date-layout";
import { widgetLabels } from "./profile-date-drag";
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
  onPendingChange, onChangeField, onChangeSharing, onChangeOptions, onAdd, onCancel, onMoveField, onArchive, onClose,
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
  onClose: () => void;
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
    <div className="stack-tight">
      <h3>{newField ? `Add ${widgetLabels[field.type]} Field` : `${widgetLabels[field.type]} Field`}</h3>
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
      <div className="row">
        <Button type="button" className="date-compact-button" onClick={onAdd}>Add field</Button>
        <button type="button" className="date-text-button" onClick={onCancel}>Cancel</button>
      </div>
    </> : selectedField && fieldContainer && <>
      {field.type === "date" && <p className="hint">{dateFormatLabels[field.format]} · Format fixed</p>}
      {field.type === "text" && <p className="hint">{textFormatLabels[field.format]} · Length fixed</p>}
      {field.type === "choice" && <p className="hint">{choiceSelectionLabels[field.selection]} selection · Selection fixed</p>}
      <MoveFieldTo key={selectedField.id} destinations={destinations.filter(({ id }) => id !== fieldContainer.id)}
        onMove={(container) => onMoveField(selectedField, fieldContainer.id, container)} />
      <div className="row spread">
        <button type="button" className="date-text-button date-remove" aria-label={`Archive ${field.name.trim()}`}
          disabled={!field.name.trim()} onClick={() => onArchive(selectedField, fieldContainer.id)}>Archive</button>
        <button type="button" className="date-text-button" onClick={onClose}>Done</button>
      </div>
    </>}
  </>;
}

export function GroupInspector({ group, parent, layout, prefix, showErrors, changeLayout, onAddSubsection, onRemoved, onClose }: {
  group: DateSubsection; parent?: DateSection | undefined; layout: DateLayout; prefix: string; showErrors: boolean;
  changeLayout: (update: (current: DateLayout) => DateLayout) => void;
  onAddSubsection: (section: DateSection) => void;
  onRemoved: (message: string, focusId: string) => void;
  onClose: () => void;
}) {
  const kind = parent ? "subsection" : "section";
  const name = groupName(group, parent);
  const label = parent ? "Subsection name" : "Section name";
  const section = parent ?? layout.sections.find(({ id }) => id === group.id);
  if (!section) return null;
  const receiver = parent ?? sectionReceiver(layout, section);
  const lastSection = !parent && layout.sections.length < 2;
  return <>
    <h3>{parent ? "Subsection" : "Section"}</h3>
    <Field label={label} error={showErrors && !group.name.trim() ? `Enter a ${kind} name.` : undefined}
      controlProps={{ id: prefix + "inspect-name", value: group.name, maxLength: 60, required: true, onChange: (event) => {
        const name = event.target.value;
        changeLayout((current) => updateSection(current, section.id, (item) => parent
          ? updateSubsection(item, group.id, (subsection) => ({ ...subsection, name }))
          : { ...item, name }));
      } }} />
    {!parent && <SectionIconPicker value={section.icon}
      onChange={(icon) => changeLayout((current) => updateSection(current, section.id, (item) => ({ ...item, icon })))} />}
    {!parent && <div><Button type="button" variant="secondary" className="date-compact-button" onClick={() => onAddSubsection(section)}>Add subsection</Button></div>}
    <div className="row spread">
      <button type="button" className="date-text-button date-remove" aria-label={`Remove ${kind} ${name}`}
        disabled={lastSection} aria-describedby={lastSection ? prefix + "last-section" : undefined} onClick={() => {
        changeLayout((current) => parent
          ? updateSection(current, parent.id, (item) => removeSubsection(item, group))
          : removeSection(current, section));
        onRemoved(`${name} removed. Its fields moved to ${receiver ? groupName(receiver) : "another section"}.`, receiver?.id ?? "");
      }}>Remove {kind}</button>
      <button type="button" className="date-text-button" onClick={onClose}>Done</button>
    </div>
    {lastSection && <p className="hint" id={prefix + "last-section"}>A layout needs at least one section.</p>}
  </>;
}
