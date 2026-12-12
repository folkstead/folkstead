import { Fragment, useContext, useId, useLayoutEffect, useState } from "react";
import type { FormEvent } from "react";
import type { Community } from "@folkstead/contracts/community";
import {
  allowsCommunityMembers, allowsSelectedMembers, profileChoiceSelectionSchema, profileDateFormatSchema, profileDateSettingsSchema,
  profileDateSharingSchema, profileTextFormatSchema, requiredProfileCountsSchema, updateProfileDateSettingsSchema,
} from "@folkstead/contracts/profile-dates";
import type { ProfileDateSettings } from "@folkstead/contracts/profile-dates";
import { Button, Field, PageHeader } from "@folkstead/ui/controls";
import { ApiError, api, communityPath, jsonPost } from "../../api";
import { accessDenied, NoticeContext, useAction, useLoad } from "../../state";
import { moveBy, removeSection, removeSubsection, sectionReceiver, updateFieldOrder, updateSection, updateSubsection, withDefaultSection } from "./profile-date-layout";
import type { DateField, DateLayout, DateSection, DateSubsection, NewField, SettingsField } from "./profile-date-layout";
import { DateAddMenu, DateDragCanvas, DateEndTarget, DateToolbox, DateWidget, templateKind, useDateCanvasMotion, widgetLabels } from "./profile-date-drag";
import type { DatePlacement, WidgetKind } from "./profile-date-drag";
import { ChoiceOptionsEditor, newOption, optionsError } from "./choice-options-editor";
import type { ChoiceOptionDraft } from "./choice-options-editor";
import {
  choiceSelectionHints, choiceSelectionLabels, choiceSelectionOptions, dateFormatLabels, dateSharingLabels, fieldDetail, MoveControls, MoveFieldTo, SectionIconPicker,
  SettingsPreview, textFormatLabels, textLimitLabels,
} from "./profile-date-settings-controls";

function emptyField(kind: WidgetKind): NewField {
  const base = { name: "", helpText: "", required: false };
  switch (kind) {
    case "date": return { ...base, type: "date", format: "month-day", sharing: "selected-or-community" };
    case "text": return { ...base, type: "text", format: "short", sharing: "community-visible" };
    case "link": return { ...base, type: "link", sharing: "community-visible" };
    case "choice": return { ...base, type: "choice", sharing: "community-visible", selection: "multiple", options: [newOption()] };
    case "phone":
    case "email": return { ...base, type: kind, sharing: "selected-or-community" };
  }
}
type Selection = { kind: "field" | "group"; id: string };
type PendingField = { field: NewField; placement: DatePlacement; launcher: string };

function requiredCount(missing: number | undefined) {
  if (missing === undefined) return "Save changes to count members.";
  if (missing === 0) return "Every member has completed this.";
  return missing === 1 ? "1 member hasn\u2019t completed this." : `${missing.toLocaleString("en-US")} members haven\u2019t completed this.`;
}

function insertBefore(ids: string[], id: string, before: string | null) {
  const index = before === null ? -1 : ids.indexOf(before);
  return index < 0 ? [...ids, id] : [...ids.slice(0, index), id, ...ids.slice(index)];
}

export function ProfileDateSettingsPage(props: { community: Community; initial: ProfileDateSettings }) {
  return <SettingsForm key={props.community.id} {...props} />;
}

function SettingsForm({ community, initial }: { community: Community; initial: ProfileDateSettings }) {
  const [seeded] = useState(() => withDefaultSection(initial));
  const [draft, setDraft] = useState(seeded);
  const [lastSaved, setLastSaved] = useState(seeded);
  const [selection, setSelection] = useState<Selection>();
  const [newField, setNewField] = useState<PendingField>();
  const [invalidName, setInvalidName] = useState(false);
  const [validateNames, setValidateNames] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [announcement, announce] = useState("");
  const [focusTarget, setFocusTarget] = useState<{ id: string }>();
  const prefix = useId();
  const action = useAction();
  const motion = useDateCanvasMotion();
  const notice = useContext(NoticeContext);
  const path = communityPath(community.id) + "/profile-dates/settings";
  const { layout } = draft;
  const definitions = new Map(draft.fields.map((field) => [field.id, field]));
  const archivedFields = draft.fields.filter(({ archived }) => archived);
  const groups = layout.sections.flatMap((section) => [
    { group: section, parent: undefined },
    ...section.subsections.map((subsection) => ({ group: subsection, parent: section })),
  ]);
  const destinations = [
    ...layout.sections.flatMap((section) => [
      { id: section.id, name: section.name.trim() || "Untitled section", fieldIds: section.fieldIds },
      ...section.subsections.map((subsection) => ({
        id: subsection.id,
        name: `${section.name.trim() || "Untitled section"} / ${subsection.name.trim() || "Untitled subsection"}`,
        fieldIds: subsection.fieldIds,
      })),
    ]),
  ];
  const selectedField = selection?.kind === "field" ? definitions.get(selection.id) : undefined;
  const selectedGroup = selection?.kind === "group" ? groups.find(({ group }) => group.id === selection.id) : undefined;
  const fieldContainer = selectedField && destinations.find(({ fieldIds }) => fieldIds.includes(selectedField.id));
  const firstSection = layout.sections[0];
  const creationContainer = newField && destinations.find(({ id }) => id === newField.placement.container);
  const dragDisabled = !!newField || action.pending;
  const savedSelected = lastSaved.fields.find(({ id }) => id === selectedField?.id);
  const counted = !newField && !!savedSelected?.required && !savedSelected.archived;
  const counts = useLoad((signal) => api(path.replace("/settings", "/required-counts"), requiredProfileCountsSchema, { signal, cache: "no-store" }), {
    key: community.id + ":" + lastSaved.revision, enabled: counted,
    onError: (error) => {
      if (accessDenied(error)) setUnavailable(true);
    },
  });

  useLayoutEffect(() => {
    if (!focusTarget) return;
    const target = document.getElementById(prefix + focusTarget.id);
    const disclosure = target?.closest("details");
    if (disclosure) disclosure.open = true;
    target?.focus();
  }, [focusTarget, prefix]);

  function focus(id: string) {
    setFocusTarget({ id });
  }

  function inspect(kind: Selection["kind"], id: string) {
    if (newField) return;
    setSelection({ kind, id });
    focus("inspect-name");
  }

  function startAdd(placement: DatePlacement, launcher: string, kind: WidgetKind) {
    if (dragDisabled) return;
    motion.capture();
    setNewField({ field: emptyField(kind), placement, launcher });
    setInvalidName(false);
    announce(`Adding ${widgetLabels[kind]} widget to ${destinations.find(({ id }) => id === placement.container)?.name}.`);
    focus("inspect-name");
  }

  function changeLayout(update: (current: DateLayout) => DateLayout, droppedId?: string) {
    motion.capture(droppedId);
    setDraft((current) => ({ ...current, layout: update(current.layout) }));
  }

  function changeField(id: string, update: { name?: string; helpText?: string; required?: boolean }) {
    setDraft((current) => ({ ...current, fields: current.fields.map((field) => field.id === id ? { ...field, ...update } : field) }));
  }

  function changeSharing(id: string, sharing: DateField["sharing"]) {
    setDraft((current) => ({
      ...current, fields: current.fields.map((field) => field.id === id && (field.type === "date" || field.type === "phone" || field.type === "email") ? { ...field, sharing } : field),
    }));
  }

  function changeOptions(id: string, options: ChoiceOptionDraft[]) {
    setDraft((current) => ({
      ...current, fields: current.fields.map((field) => field.id === id && field.type === "choice" ? { ...field, options } : field),
    }));
  }

  function addField() {
    const problem = newField?.field.type === "choice" ? optionsError(newField.field.options) : undefined;
    if (!newField || !newField.field.name.trim() || problem) {
      setInvalidName(true);
      focus(newField?.field.name.trim() ? "inspect-options" : "inspect-name");
      return;
    }
    const { container, before } = newField.placement;
    const field = { ...newField.field, id: crypto.randomUUID(), archived: false };
    motion.capture();
    setDraft((current) => ({
      ...current,
      fields: [...current.fields, field],
      layout: updateFieldOrder(current.layout, container, (ids) => insertBefore(ids, field.id, before)),
    }));
    setNewField(undefined);
    setSelection({ kind: "field", id: field.id });
    announce(`${field.name} added to ${creationContainer?.name}.`);
    focus(field.id);
  }

  function moveField(field: SettingsField, source: string, { container, before }: DatePlacement, dropped = false) {
    const destination = destinations.find(({ id }) => id === container);
    if (!destination || before === field.id || (before !== null && !destination.fieldIds.includes(before))) return;
    const order = insertBefore(destination.fieldIds.filter((id) => id !== field.id), field.id, before);
    if (source === container && order.every((id, index) => id === destination.fieldIds[index])) {
      announce("Drag ended. Layout unchanged.");
      return;
    }
    changeLayout((current) => updateFieldOrder(
      updateFieldOrder(current, source, (ids) => ids.filter((id) => id !== field.id)),
      container, () => order,
    ), dropped ? field.id : undefined);
    announce(`${field.name} moved to ${destination.name}, position ${order.indexOf(field.id) + 1}.`);
    focus(field.id);
  }

  function dropField(source: string, placement: DatePlacement) {
    if (dragDisabled) return;
    const kind = templateKind(source);
    if (kind) {
      startAdd(placement, `add:${placement.container}`, kind);
      return;
    }
    const field = definitions.get(source);
    const origin = destinations.find(({ fieldIds }) => fieldIds.includes(source));
    if (field && origin) moveField(field, origin.id, placement, true);
  }

  function changeArchiveStatus(field: SettingsField, container: string, archived: boolean) {
    setDraft((current) => ({
      ...current,
      fields: current.fields.map((item) => item.id === field.id ? { ...item, archived } : item),
      layout: updateFieldOrder(current.layout, container, (ids) => archived
        ? ids.filter((id) => id !== field.id)
        : [...ids, field.id]),
    }));
    if (archived) setSelection(undefined);
    announce(`${field.name} ${archived ? "archived" : `restored to ${destinations.find(({ id }) => id === container)?.name}`}.`);
    focus(field.id);
  }

  function addGroup(parent?: DateSection) {
    const group = { id: crypto.randomUUID(), name: parent ? "New subsection" : "New section", fieldIds: [] };
    changeLayout((current) => parent
      ? updateSection(current, parent.id, (section) => ({ ...section, subsections: [...section.subsections, group] }))
      : { ...current, sections: [...current.sections, { ...group, icon: null, subsections: [] }] });
    inspect("group", group.id);
  }

  function resetSettings(latest: ProfileDateSettings) {
    const settings = withDefaultSection(latest);
    setDraft(settings);
    setLastSaved(settings);
    setNewField(undefined);
    setSelection(undefined);
    setValidateNames(false);
    setConflict(false);
  }

  function reload() {
    void action.run(async (isCurrent) => {
      try {
        const latest = await api(path, profileDateSettingsSchema);
        if (isCurrent()) {
          resetSettings(latest);
          announce("Latest profile fields loaded.");
          focus("add-date");
        }
      } catch (error) {
        if (isCurrent() && accessDenied(error)) setUnavailable(true);
        else throw error;
      }
    });
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (action.pending || conflict || newField) return;
    const { revision, ...settings } = draft;
    const parsed = updateProfileDateSettingsSchema.safeParse({ ...settings, expectedRevision: revision });
    if (!parsed.success) {
      setValidateNames(true);
      const unnamed = draft.fields.find(({ name }) => !name.trim());
      const unlabeled = draft.fields.find((field) => field.type === "choice" && !field.archived && optionsError(field.options));
      const optionProblem = unlabeled?.type === "choice" ? optionsError(unlabeled.options) : undefined;
      action.setStatus({ message: !unnamed && optionProblem ? optionProblem : "Enter a name for each field, section, and subsection.", fields: {} });
      if (unnamed) {
        inspect("field", unnamed.id);
      } else if (unlabeled) {
        inspect("field", unlabeled.id);
      } else {
        const unnamedGroup = layout.sections.flatMap((section) => [section, ...section.subsections])
          .find(({ name }) => !name.trim());
        if (unnamedGroup) inspect("group", unnamedGroup.id);
      }
      return;
    }
    void action.run(async (isCurrent) => {
      try {
        const saved = await api(path, profileDateSettingsSchema, { ...jsonPost(parsed.data), method: "PUT" });
        if (!isCurrent()) return;
        setDraft(saved);
        setLastSaved(saved);
        setValidateNames(false);
        notice("Profile fields saved.");
      } catch (error) {
        if (error instanceof ApiError && error.status === 409) {
          if (isCurrent()) {
            setConflict(true);
            focus("conflict");
          }
        } else if (accessDenied(error)) {
          if (isCurrent()) setUnavailable(true);
        } else throw error;
        return;
      }
      try {
        const latest = await api(path, profileDateSettingsSchema);
        if (isCurrent()) {
          setDraft(latest);
          setLastSaved(latest);
        }
      } catch (error) {
        if (!isCurrent()) return;
        if (accessDenied(error)) setUnavailable(true);
        else action.setStatus({ message: "Settings were saved. The latest settings couldn't be loaded.", fields: {} });
      }
    });
  }

  function fields(ids: string[], container: string) {
    const pendingBefore = newField?.placement.container === container ? newField.placement.before : undefined;
    const pendingWidget = <li className="date-pending-widget" aria-label={`Pending ${newField?.field.type} widget`}>New {newField?.field.type} <span>Pending</span></li>;
    return <>
      {(ids.length > 0 || pendingBefore !== undefined) && <ul className="date-list">{ids.map((id, index) => {
        const field = definitions.get(id);
        if (!field) return null;
        const fieldName = field.name.trim() || `Untitled ${field.type}`;
        const selected = selection?.kind === "field" && selection.id === id && !newField;
        return <Fragment key={id}>
          {pendingBefore === id && pendingWidget}
          <DateWidget id={id} name={fieldName} container={container} disabled={dragDisabled} selected={selected}>
            <button type="button" id={prefix + id} className="date-field-name" aria-pressed={selected}
              aria-label={`Edit ${fieldName}`} aria-controls={prefix + "inspector"} aria-disabled={!!newField || undefined}
              aria-describedby={prefix + "details:" + id}
              onClick={() => inspect("field", id)}>
              <span>{fieldName}</span>
              <span className="hint" id={prefix + "details:" + id}>{fieldDetail(field)}</span>
            </button>
            <MoveControls name={fieldName} index={index} count={ids.length} disabled={dragDisabled} onMove={(offset) => {
              changeLayout((current) => updateFieldOrder(current, container, (order) => moveBy(order, index, offset)));
              announce(`${fieldName} moved to position ${index + offset + 1}.`);
              focus(id);
            }} />
          </DateWidget>
        </Fragment>;
      })}{pendingBefore === null && pendingWidget}</ul>}
      <DateEndTarget container={container} disabled={dragDisabled} />
    </>;
  }

  function groupName(group: DateSubsection, parent?: DateSection) {
    return group.name.trim() || (parent ? "Untitled subsection" : "Untitled section");
  }

  function groupHeader(group: DateSubsection, index: number, count: number, onMove: (offset: -1 | 1) => void, parent?: DateSection) {
    const name = groupName(group, parent);
    const kind = parent ? "subsection" : "section";
    const Heading = parent ? "h4" : "h3";
    return <div className="date-group-header">
      <Heading>
        <button type="button" className="date-group-name" id={prefix + group.id} aria-controls={prefix + "inspector"}
          aria-label={`Edit ${kind} ${name}`} aria-pressed={selection?.kind === "group" && selection.id === group.id && !newField}
          aria-disabled={!!newField || undefined} onClick={() => inspect("group", group.id)}>
          {name}
        </button>
      </Heading>
      <MoveControls name={name} index={index} count={count} disabled={dragDisabled} onMove={(offset) => {
        onMove(offset);
        announce(`${name} moved to position ${index + offset + 1}.`);
        focus(group.id);
      }} />
      <DateAddMenu name={name} id={prefix + "add:" + group.id} disabled={dragDisabled}
        onAdd={(kind) => startAdd({ container: group.id, before: null }, "add:" + group.id, kind)} />
    </div>;
  }

  function closeInspector() {
    if (selection) focus(selection.id);
    setSelection(undefined);
  }

  function sharingHint(sharing: DateField["sharing"], saved: DateField["sharing"] | undefined, noun: string) {
    if (sharing === "only-me") return "Saving Only Me clears existing sharing choices for this field.";
    const base = sharing === "selected-members" ? `Members can choose Only Me or pick specific members for this ${noun}.`
      : sharing === "member-chooses" ? `Members can choose Only Me or Community Members for this ${noun}.`
        : "Members can choose Only Me, pick specific members, or share with Community Members.";
    const removed = [
      saved && allowsSelectedMembers(saved) && !allowsSelectedMembers(sharing) ? " Saving this clears members\u2019 Selected Members choices for this field." : "",
      saved && allowsCommunityMembers(saved) && !allowsCommunityMembers(sharing) ? " Saving this clears members\u2019 Community Members choices for this field." : "",
    ].join("");
    return base + removed;
  }

  function fieldInspector() {
    const field = newField?.field ?? selectedField;
    if (!field) return null;
    const savedField = lastSaved.fields.find(({ id }) => id === selectedField?.id);
    const savedOptions = savedField?.type === "choice" ? savedField.options : [];
    const showErrors = newField ? invalidName : validateNames;
    const communityVisible = newField ? <div className="field">
      <span className="field-label">Sharing</span>
      <span>Community Visible</span>
      <span className="hint">Members see this before they enter anything. What they save appears on their profile for Community Members only after they confirm. Sharing is fixed when you add the field.</span>
    </div> : <p className="hint">Community Visible · Sharing fixed</p>;
    return <>
      <div className="stack-tight">
        <h3>{newField ? `Add ${widgetLabels[field.type]} Field` : `${widgetLabels[field.type]} Field`}</h3>
        <p className="hint">{newField ? creationContainer?.name : fieldContainer?.name}</p>
      </div>
      <Field label="Field name" error={showErrors && !field.name.trim() ? "Enter a field name." : undefined}
        controlProps={{ id: prefix + "inspect-name", value: field.name, maxLength: 60, required: true,
          onChange: (event) => {
            const name = event.target.value;
            if (newField) setNewField({ ...newField, field: { ...field, name } });
            else if (selectedField) changeField(selectedField.id, { name });
          } }} />
      <Field as="textarea" label="Help text (optional)" controlProps={{ value: field.helpText, maxLength: 300,
        onChange: (event) => {
          const helpText = event.target.value;
          if (newField) setNewField({ ...newField, field: { ...field, helpText } });
          else if (selectedField) changeField(selectedField.id, { helpText });
        } }} />
      <div className="stack-tight">
        <label className="check check-row">
          <input type="checkbox" checked={field.required} onChange={(event) => {
            const required = event.target.checked;
            if (newField) setNewField({ ...newField, field: { ...field, required } });
            else if (selectedField) changeField(selectedField.id, { required });
          }} />
          <span>Required</span>
        </label>
        <p className="hint">Members are asked to complete this field. They can still use the community without it, and sharing does not change.</p>
        {counted && field.required && selectedField && <p className="hint" role="status">{counts.state.status === "ready"
          ? requiredCount(counts.state.data.fields.find(({ fieldId }) => fieldId === selectedField.id)?.missing)
          : counts.state.status === "error" ? <>We couldn{"\u2019"}t count members. <button type="button" className="date-text-button" onClick={counts.reload}>Try again</button></>
            : "Counting members\u2026"}</p>}
      </div>
      {(field.type === "date" || field.type === "phone" || field.type === "email") && <Field as="select" label="Sharing options"
        hint={sharingHint(field.sharing, savedField && savedField.sharing !== "community-visible" ? savedField.sharing : undefined,
          field.type === "date" ? "date" : field.type === "phone" ? "number" : "email address")}
        controlProps={{
          value: field.sharing,
          onChange: (event) => {
            const sharing = profileDateSharingSchema.safeParse(event.target.value);
            if (!sharing.success) return;
            if (newField) setNewField({ ...newField, field: { ...field, sharing: sharing.data } });
            else if (selectedField) changeSharing(selectedField.id, sharing.data);
          },
          children: profileDateSharingSchema.options.map((value) => <option value={value} key={value}>{dateSharingLabels[value]}</option>),
        }} />}
      {field.type === "choice" && <>
        <ChoiceOptionsEditor selection={field.selection} options={field.options} saved={newField ? [] : savedOptions} addId={prefix + "inspect-options"}
          error={showErrors ? optionsError(field.options) : undefined}
          onChange={(options) => {
            if (newField) setNewField({ ...newField, field: { ...field, options } });
            else if (selectedField) changeOptions(selectedField.id, options);
          }} />
        {communityVisible}
      </>}
      {field.type === "text" && communityVisible}
      {field.type === "link" && <>
        {newField && <p className="hint">Members enter an https link. It appears on profiles as the website{"\u2019"}s domain.</p>}
        {communityVisible}
      </>}
      {newField ? <>
        {field.type === "date" && <Field as="select" label="Date format" hint="Format is fixed when you add the field." controlProps={{
          value: field.format, onChange: (event) => {
            const format = profileDateFormatSchema.safeParse(event.target.value);
            if (format.success) setNewField({ ...newField, field: { ...field, format: format.data } });
          },
          children: profileDateFormatSchema.options.map((value) => <option value={value} key={value}>{dateFormatLabels[value]}</option>),
        }} />}
        {field.type === "text" && <Field as="select" label="Length" hint="Length is fixed when you add the field." controlProps={{
          value: field.format, onChange: (event) => {
            const format = profileTextFormatSchema.safeParse(event.target.value);
            if (format.success) setNewField({ ...newField, field: { ...field, format: format.data } });
          },
          children: profileTextFormatSchema.options.map((value) => (
            <option value={value} key={value}>{textFormatLabels[value]} {"\u2014"} {textLimitLabels[value].toLowerCase()}</option>
          )),
        }} />}
        {field.type === "choice" && <Field as="select" label="Selection" hint="Selection is fixed when you add the field." controlProps={{
          value: field.selection, onChange: (event) => {
            const selection = profileChoiceSelectionSchema.safeParse(event.target.value);
            if (selection.success) setNewField({ ...newField, field: { ...field, selection: selection.data } });
          },
          children: choiceSelectionOptions.map((value) => (
            <option value={value} key={value}>{choiceSelectionLabels[value]} {"\u2014"} {choiceSelectionHints[value]}</option>
          )),
        }} />}
        <div className="row">
          <Button type="button" className="date-compact-button" onClick={addField}>Add field</Button>
          <button type="button" className="date-text-button" onClick={() => {
            motion.capture();
            setNewField(undefined);
            focus(newField.launcher);
          }}>Cancel</button>
        </div>
      </> : selectedField && fieldContainer && <>
        {field.type === "date" && <p className="hint">{dateFormatLabels[field.format]} · Format fixed</p>}
        {field.type === "text" && <p className="hint">{textFormatLabels[field.format]} · Length fixed</p>}
        {field.type === "choice" && <p className="hint">{choiceSelectionLabels[field.selection]} selection · Selection fixed</p>}
        <MoveFieldTo key={selectedField.id} destinations={destinations.filter(({ id }) => id !== fieldContainer.id)}
          onMove={(container) => moveField(selectedField, fieldContainer.id, { container, before: null })} />
        <div className="row spread">
          <button type="button" className="date-text-button date-remove" aria-label={`Archive ${field.name.trim()}`}
            disabled={!field.name.trim()} onClick={() => changeArchiveStatus(selectedField, fieldContainer.id, true)}>Archive</button>
          <button type="button" className="date-text-button" onClick={closeInspector}>Done</button>
        </div>
      </>}
    </>;
  }

  function groupInspector(group: DateSubsection, parent?: DateSection) {
    const kind = parent ? "subsection" : "section";
    const name = groupName(group, parent);
    const label = parent ? "Subsection name" : "Section name";
    const section = parent ?? layout.sections.find(({ id }) => id === group.id);
    if (!section) return null;
    const receiver = parent ?? sectionReceiver(layout, section);
    const lastSection = !parent && layout.sections.length < 2;
    return <>
      <h3>{parent ? "Subsection" : "Section"}</h3>
      <Field label={label} error={validateNames && !group.name.trim() ? `Enter a ${kind} name.` : undefined}
        controlProps={{ id: prefix + "inspect-name", value: group.name, maxLength: 60, required: true, onChange: (event) => {
          const name = event.target.value;
          changeLayout((current) => updateSection(current, section.id, (item) => parent
            ? updateSubsection(item, group.id, (subsection) => ({ ...subsection, name }))
            : { ...item, name }));
        } }} />
      {!parent && <SectionIconPicker value={section.icon}
        onChange={(icon) => changeLayout((current) => updateSection(current, section.id, (item) => ({ ...item, icon })))} />}
      {!parent && <div><Button type="button" variant="secondary" className="date-compact-button" onClick={() => addGroup(section)}>Add subsection</Button></div>}
      <div className="row spread">
        <button type="button" className="date-text-button date-remove" aria-label={`Remove ${kind} ${name}`}
          disabled={lastSection} aria-describedby={lastSection ? prefix + "last-section" : undefined} onClick={() => {
          changeLayout((current) => parent
            ? updateSection(current, parent.id, (item) => removeSubsection(item, group))
            : removeSection(current, section));
          setSelection(undefined);
          announce(`${name} removed. Its fields moved to ${receiver ? groupName(receiver) : "another section"}.`);
          focus(receiver?.id ?? "");
        }}>Remove {kind}</button>
        <button type="button" className="date-text-button" onClick={closeInspector}>Done</button>
      </div>
      {lastSection && <p className="hint" id={prefix + "last-section"}>A layout needs at least one section.</p>}
    </>;
  }

  if (unavailable) return <PageHeader title="This page is unavailable.">It may have been removed, or you may not have access to it.</PageHeader>;
  return <>
    <PageHeader eyebrow={community.name} title="Profile Fields">Choose the fields members of {community.name} can add to their profiles.</PageHeader>
    <form className="stack" onSubmit={save} aria-busy={action.pending} data-release-editing={draft !== lastSaved || !!newField || action.pending || undefined} noValidate>
      <fieldset className="form-stack min-w-0" disabled={action.pending}>
        <DateDragCanvas onDrop={dropField} onDragStart={motion.stop} announce={announce}>
          <div className="layout date-settings-layout">
            <section ref={motion.scope} className="panel date-structure" aria-labelledby={prefix + "structure"}>
              <header className="row spread date-structure-header">
                <h2 id={prefix + "structure"}>Fields and Sections</h2>
                <button type="button" className="date-text-button" disabled={dragDisabled} onClick={() => addGroup()}>Add section</button>
              </header>
              <DateToolbox ids={{
                date: prefix + "add-date", text: prefix + "add-text", link: prefix + "add-link", choice: prefix + "add-choice",
                phone: prefix + "add-phone", email: prefix + "add-email",
              }} disabled={dragDisabled} onAdd={(kind) => startAdd({
                container: selectedGroup?.group.id ?? fieldContainer?.id ?? firstSection?.id ?? "", before: null,
              }, "add-" + kind, kind)} />
              {layout.sections.map((section, index) => <section className="date-group" aria-label={groupName(section)} key={section.id}>
                {groupHeader(section, index, layout.sections.length, (offset) => {
                  changeLayout((current) => ({ ...current, sections: moveBy(current.sections, index, offset) }));
                })}
                {fields(section.fieldIds, section.id)}
                {section.subsections.map((subsection, subIndex) => <section className="date-subgroup"
                  aria-label={groupName(subsection, section)} key={subsection.id}>
                  {groupHeader(subsection, subIndex, section.subsections.length, (offset) => {
                    changeLayout((current) => updateSection(current, section.id,
                      (item) => ({ ...item, subsections: moveBy(item.subsections, subIndex, offset) })));
                  }, section)}
                  {fields(subsection.fieldIds, subsection.id)}
                </section>)}
              </section>)}
              {archivedFields.length > 0 && <details className="date-archive">
                <summary>{`Archived fields (${archivedFields.length})`}</summary>
                <p className="hint">Restored fields return to the end of the first section. Saved values stay private when restored.</p>
                <ul className="date-list">
                  {archivedFields.map((field) => <li className="date-archived-row" key={field.id}>
                    <span>{field.name}</span>
                    <button type="button" className="date-text-button" id={prefix + field.id} aria-label={`Restore ${field.name}`} disabled={dragDisabled || !firstSection}
                      onClick={() => firstSection && changeArchiveStatus(field, firstSection.id, false)}>Restore</button>
                  </li>)}
                </ul>
              </details>}
            </section>
            <div className="date-sidebar">
              <section className="panel date-inspector form-stack" id={prefix + "inspector"} aria-label="Property Inspector">
                <h2>Property Inspector</h2>
                {newField || (selectedField && fieldContainer) ? fieldInspector()
                  : selectedGroup ? groupInspector(selectedGroup.group, selectedGroup.parent)
                  : <p className="hint">Select a field, section, or subsection to edit its properties.</p>}
              </section>
              <div className="stack-tight">
                {conflict && <>
                  <p className="error" role="alert" tabIndex={-1} id={prefix + "conflict"}>
                    Profile fields changed since you opened them. Your draft is still here.
                  </p>
                  <div><Button type="button" variant="secondary" disabled={action.pending} onClick={reload}>Discard draft and reload</Button></div>
                </>}
                {action.status.message && <p className="error" role="alert">
                  {action.status.fields.fields?.[0] ?? action.status.fields.layout?.[0] ?? action.status.message}
                </p>}
                <div className="row">
                  <Button type="submit" pending={action.pending} disabled={conflict || !!newField}>Save changes</Button>
                </div>
              </div>
              <SettingsPreview layout={layout} definitions={definitions} />
            </div>
          </div>
        </DateDragCanvas>
      </fieldset>
      <p className="sr-only" role="status">{announcement}</p>
    </form>
  </>;
}
