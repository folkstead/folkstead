import { useContext, useId, useLayoutEffect, useState } from "react";
import type { FormEvent } from "react";
import type { Community } from "../../../../../libs/contracts/src/community";
import { profileDateFormatSchema, profileDateSettingsSchema, updateProfileDateSettingsSchema } from "../../../../../libs/contracts/src/profile-dates";
import type { ProfileDateSettings } from "../../../../../libs/contracts/src/profile-dates";
import { Button, Field } from "../../../../../libs/ui/src/controls";
import { ApiError, api, communityPath, jsonPost } from "../../api";
import { Intro } from "../../routes/communities";
import { NoticeContext, useAction } from "../../state";
import { mainList, moveBy, removeSection, removeSubsection, updateFieldOrder, updateSection, updateSubsection } from "./profile-date-layout";
import type { DateField, DateLayout, DateSection } from "./profile-date-layout";
import { dateFormatLabels, GroupActions, MoveControls, MoveFieldTo, SettingsPreview } from "./profile-date-settings-controls";

const emptyField: Omit<DateField, "id" | "archived"> = { name: "", helpText: "", format: "month-day" };

function settingsAccessDenied(error: unknown) {
  return error instanceof ApiError && (error.status === 401 || error.status === 403 || error.status === 404);
}

export function ProfileDateSettingsPage(props: { community: Community; initial: ProfileDateSettings }) {
  return <SettingsForm key={props.community.id} {...props} />;
}

function SettingsForm({ community, initial }: { community: Community; initial: ProfileDateSettings }) {
  const [draft, setDraft] = useState(initial);
  const [selectedId, setSelectedId] = useState<string>();
  const [newField, setNewField] = useState<typeof emptyField>();
  const [invalidName, setInvalidName] = useState(false);
  const [validateNames, setValidateNames] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [announcement, announce] = useState("");
  const [focusTarget, setFocusTarget] = useState<{ id: string }>();
  const prefix = useId();
  const action = useAction();
  const notice = useContext(NoticeContext);
  const path = communityPath(community.id) + "/profile-dates/settings";
  const { layout } = draft;
  const definitions = new Map(draft.fields.map((field) => [field.id, field]));
  const archivedFields = draft.fields.filter(({ archived }) => archived);
  const destinations = [
    { id: mainList, name: "Main list" },
    ...layout.sections.flatMap((section) => [
      { id: section.id, name: section.name.trim() || "Untitled section" },
      ...section.subsections.map((subsection) => ({
        id: subsection.id,
        name: `${section.name.trim() || "Untitled section"} / ${subsection.name.trim() || "Untitled subsection"}`,
      })),
    ]),
  ];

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

  function changeLayout(update: (current: DateLayout) => DateLayout) {
    setDraft((current) => ({ ...current, layout: update(current.layout) }));
  }

  function changeField(id: string, update: Partial<Pick<DateField, "name" | "helpText">>) {
    setDraft((current) => ({ ...current, fields: current.fields.map((field) => field.id === id ? { ...field, ...update } : field) }));
  }

  function addField() {
    if (!newField || !newField.name.trim()) {
      setInvalidName(true);
      focus("new-field");
      return;
    }
    const field = { ...newField, id: crypto.randomUUID(), archived: false };
    setDraft((current) => ({
      ...current,
      fields: [...current.fields, field],
      layout: updateFieldOrder(current.layout, mainList, (ids) => [...ids, field.id]),
    }));
    setNewField(undefined);
    setSelectedId(field.id);
    announce(`${field.name} added to Main list.`);
    focus(field.id);
  }

  function changeArchiveStatus(field: DateField, container: string, archived: boolean) {
    setDraft((current) => ({
      ...current,
      fields: current.fields.map((item) => item.id === field.id ? { ...item, archived } : item),
      layout: updateFieldOrder(current.layout, container, (ids) => archived
        ? ids.filter((id) => id !== field.id)
        : [...ids, field.id]),
    }));
    if (archived && selectedId === field.id) setSelectedId(undefined);
    announce(`${field.name} ${archived ? "archived" : "restored to Main list"}.`);
    focus(field.id);
  }

  function addGroup(parent?: DateSection) {
    const group = { id: crypto.randomUUID(), name: parent ? "New subsection" : "New section", fieldIds: [] };
    changeLayout((current) => parent
      ? updateSection(current, parent.id, (section) => ({ ...section, subsections: [...section.subsections, group] }))
      : { ...current, sections: [...current.sections, { ...group, subsections: [] }] });
    focus(group.id);
  }

  function resetSettings(settings: ProfileDateSettings) {
    setDraft(settings);
    setNewField(undefined);
    setSelectedId(undefined);
    setValidateNames(false);
    setConflict(false);
  }

  function reload() {
    void action.run(async (isCurrent) => {
      try {
        const latest = await api(path, profileDateSettingsSchema);
        if (isCurrent()) {
          resetSettings(latest);
          announce("Latest Profile Dates settings loaded.");
          focus("enabled");
        }
      } catch (error) {
        if (isCurrent() && settingsAccessDenied(error)) setUnavailable(true);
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
      action.setStatus({ message: draft.enabled
        ? "Enter a name for each date, section, and subsection."
        : "Turn on Profile Dates to finish naming dates and sections before saving.", fields: {} });
      const unnamed = draft.fields.find(({ name }) => !name.trim());
      if (!draft.enabled) focus("enabled");
      else if (unnamed) {
        setSelectedId(unnamed.id);
        focus("edit-field");
      } else {
        const unnamedGroup = layout.sections.flatMap((section) => [section, ...section.subsections])
          .find(({ name }) => !name.trim());
        if (unnamedGroup) focus(unnamedGroup.id);
      }
      return;
    }
    void action.run(async (isCurrent) => {
      try {
        const saved = await api(path, profileDateSettingsSchema, { ...jsonPost(parsed.data), method: "PUT" });
        if (!isCurrent()) return;
        setDraft(saved);
        setValidateNames(false);
        notice("Profile Dates settings saved.");
      } catch (error) {
        if (error instanceof ApiError && error.status === 409) {
          if (isCurrent()) {
            setConflict(true);
            focus("conflict");
          }
        } else if (settingsAccessDenied(error)) {
          if (isCurrent()) setUnavailable(true);
        } else throw error;
        return;
      }
      try {
        const latest = await api(path, profileDateSettingsSchema);
        if (isCurrent()) setDraft(latest);
      } catch (error) {
        if (!isCurrent()) return;
        if (settingsAccessDenied(error)) setUnavailable(true);
        else action.setStatus({ message: "Settings were saved. The latest settings couldn't be loaded.", fields: {} });
      }
    });
  }

  function fields(ids: string[], container: string) {
    return <ul className="date-list">
      {ids.map((id, index) => {
        const field = definitions.get(id);
        if (!field) return null;
        const name = field.name.trim() || "Untitled date";
        const editing = id === selectedId;
        return <li key={id} aria-label={name}>
          <div className="date-field-row" data-editing={editing || undefined}>
            <button type="button" id={prefix + id} className="date-field-name" aria-expanded={editing} aria-label={`Edit ${name}`}
              aria-controls={editing ? prefix + "date-editor" : undefined} aria-disabled={!!newField || undefined} onClick={() => {
                if (newField) return;
                setSelectedId(editing ? undefined : id);
                if (!editing) focus("edit-field");
              }}>
              <span>{name}</span>
              <span className="hint">{dateFormatLabels[field.format]}</span>
            </button>
            <MoveControls name={name} index={index} count={ids.length} onMove={(offset) => {
              changeLayout((current) => updateFieldOrder(current, container, (order) => moveBy(order, index, offset)));
              announce(`${name} moved to position ${index + offset + 1}.`);
              focus(id);
            }} />
          </div>
          {editing && <section id={prefix + "date-editor"} className="date-inline-editor form-stack" aria-labelledby={prefix + "edit-heading"}>
            <div className="row spread">
              <h4 id={prefix + "edit-heading"}>Edit date field</h4>
              <button type="button" className="date-text-button" onClick={() => { setSelectedId(undefined); focus(id); }}>Done</button>
            </div>
            <Field label="Field name" error={validateNames && !field.name.trim() ? "Enter a field name." : undefined}
              controlProps={{ id: prefix + "edit-field", value: field.name, maxLength: 60, required: true,
                onChange: (event) => changeField(id, { name: event.target.value }) }} />
            <Field as="textarea" label="Help text (optional)" controlProps={{ value: field.helpText, maxLength: 300,
              onChange: (event) => changeField(id, { helpText: event.target.value }) }} />
            <div className="date-field-actions">
              <MoveFieldTo destinations={destinations.filter(({ id: target }) => target !== container)} onMove={(target) => {
                changeLayout((current) => updateFieldOrder(
                  updateFieldOrder(current, container, (order) => order.filter((item) => item !== id)),
                  target, (order) => [...order, id],
                ));
                announce(`${name} moved to ${destinations.find(({ id: destination }) => destination === target)?.name}.`);
                focus(id);
              }} />
              <button type="button" className="date-text-button date-remove" aria-label={`Archive ${name}`} disabled={!field.name.trim()}
                onClick={() => changeArchiveStatus(field, container, true)}>Archive</button>
            </div>
          </section>}
        </li>;
      })}
    </ul>;
  }

  if (unavailable) return <Intro title="This page is unavailable." />;
  return <>
    <Intro title="Profile fields">Choose the dates members of {community.name} can add to their profiles.</Intro>
    <form className="stack" onSubmit={save} aria-busy={action.pending} noValidate>
      <fieldset className="form-stack min-w-0" disabled={action.pending}>
        <div className="panel stack-tight">
          <label className="check" htmlFor={prefix + "enabled"}>
            <input id={prefix + "enabled"} type="checkbox" checked={draft.enabled} disabled={!!newField} aria-describedby={prefix + "enabled-help"}
              onChange={(event) => setDraft({ ...draft, enabled: event.target.checked })} /> Enable Profile Dates
          </label>
          <p id={prefix + "enabled-help"} className="hint">When turned off, fields and saved dates are kept, and members will need to share any dates again after re-enabling.</p>
        </div>
        {draft.enabled && <div className="layout date-settings-layout">
          <section className="panel date-structure" aria-labelledby={prefix + "structure"}>
            <header className="row spread date-structure-header">
              <h2 id={prefix + "structure"}>Date fields and sections</h2>
              <div className="row">
                  <Button type="button" variant="secondary" className="date-compact-button" id={prefix + "add-date"} disabled={!!newField} onClick={() => {
                    setSelectedId(undefined);
                    setNewField(emptyField);
                    setInvalidName(false);
                    focus("new-field");
                  }}>Add date</Button>
                  <button type="button" className="date-text-button" onClick={() => addGroup()}>Add section</button>
              </div>
            </header>
            {newField && <section className="date-inline-editor form-stack" aria-labelledby={prefix + "add-heading"}>
              <h3 id={prefix + "add-heading"}>Add date field</h3>
              <Field label="Field name" error={invalidName && !newField.name.trim() ? "Enter a field name." : undefined}
                controlProps={{ id: prefix + "new-field", value: newField.name, maxLength: 60, required: true,
                  onChange: (event) => setNewField({ ...newField, name: event.target.value }) }} />
              <Field as="textarea" label="Help text (optional)" controlProps={{ value: newField.helpText, maxLength: 300,
                onChange: (event) => setNewField({ ...newField, helpText: event.target.value }) }} />
              <Field as="select" label="Date format" hint="Format is fixed when you add the field." controlProps={{
                value: newField.format, onChange: (event) => {
                  const format = profileDateFormatSchema.safeParse(event.target.value);
                  if (format.success) setNewField({ ...newField, format: format.data });
                },
                children: profileDateFormatSchema.options.map((value) => <option value={value} key={value}>{dateFormatLabels[value]}</option>),
              }} />
              <div className="row">
                <Button type="button" className="date-compact-button" onClick={addField}>Add field</Button>
                <button type="button" className="date-text-button" onClick={() => { setNewField(undefined); focus("add-date"); }}>Cancel</button>
              </div>
            </section>}
            <section className="date-group" aria-labelledby={prefix + mainList}>
              <h3 id={prefix + mainList} tabIndex={-1}>Main list</h3>
              {layout.fieldIds.length > 0 ? fields(layout.fieldIds, mainList) : <p className="hint">No dates in the main list.</p>}
            </section>
            {layout.sections.map((section, index) => <section className="date-group"
              aria-label={section.name.trim() || "Untitled section"} key={section.id}>
              <div className="date-group-header">
                <Field label="Section name" error={validateNames && !section.name.trim() ? "Enter a section name." : undefined}
                  controlProps={{ id: prefix + section.id, value: section.name, maxLength: 60, required: true, onChange: (event) => {
                    const name = event.target.value;
                    changeLayout((current) => updateSection(current, section.id, (item) => ({ ...item, name })));
                  } }} />
                <MoveControls name={section.name.trim() || "Untitled section"} index={index} count={layout.sections.length} onMove={(offset) => {
                  changeLayout((current) => ({ ...current, sections: moveBy(current.sections, index, offset) }));
                  announce(`${section.name} moved to position ${index + offset + 1}.`);
                  focus(section.id);
                }} />
                <GroupActions name={section.name.trim() || "Untitled section"} onAdd={() => addGroup(section)} onRemove={() => {
                  changeLayout((current) => removeSection(current, section));
                  announce(`${section.name} removed. Its dates moved to Main list.`);
                  focus(mainList);
                }} />
              </div>
              {section.fieldIds.length > 0 && fields(section.fieldIds, section.id)}
              {section.subsections.map((subsection, subIndex) => <section className="date-subgroup"
                aria-label={subsection.name.trim() || "Untitled subsection"} key={subsection.id}>
                <div className="date-group-header">
                  <Field label="Subsection name" error={validateNames && !subsection.name.trim() ? "Enter a subsection name." : undefined}
                    controlProps={{ id: prefix + subsection.id, value: subsection.name, maxLength: 60, required: true, onChange: (event) => {
                      const name = event.target.value;
                      changeLayout((current) => updateSection(current, section.id,
                        (item) => updateSubsection(item, subsection.id, (sub) => ({ ...sub, name }))));
                    } }} />
                  <MoveControls name={subsection.name.trim() || "Untitled subsection"} index={subIndex} count={section.subsections.length} onMove={(offset) => {
                    changeLayout((current) => updateSection(current, section.id,
                      (item) => ({ ...item, subsections: moveBy(item.subsections, subIndex, offset) })));
                    announce(`${subsection.name} moved to position ${subIndex + offset + 1}.`);
                    focus(subsection.id);
                  }} />
                  <GroupActions name={subsection.name.trim() || "Untitled subsection"} onRemove={() => {
                    changeLayout((current) => updateSection(current, section.id, (item) => removeSubsection(item, subsection)));
                    announce(`${subsection.name} removed. Its dates moved to ${section.name}.`);
                    focus(section.id);
                  }} />
                </div>
                {subsection.fieldIds.length > 0 && fields(subsection.fieldIds, subsection.id)}
              </section>
              )}
            </section>)}
            {archivedFields.length > 0 && <details className="date-archive">
                <summary>{`Archived dates (${archivedFields.length})`}</summary>
                <p className="hint">Restored dates return to the main list. Members can choose to share them again.</p>
                <ul className="date-list">
                  {archivedFields.map((field) => <li className="date-field-row" key={field.id}>
                    <span>{field.name}</span>
                    <button type="button" className="date-text-button" id={prefix + field.id} aria-label={`Restore ${field.name}`}
                      onClick={() => changeArchiveStatus(field, mainList, false)}>Restore</button>
                  </li>)}
                </ul>
            </details>}
          </section>
          <SettingsPreview layout={layout} definitions={definitions} />
        </div>}
      </fieldset>
      <p className="sr-only" role="status">{announcement}</p>
      {conflict && <div className="stack-tight">
        <p className="error" role="alert" tabIndex={-1} id={prefix + "conflict"}>
          Profile Dates settings changed since you opened them. Your draft is still here.
        </p>
        <div><Button type="button" variant="secondary" disabled={action.pending} onClick={reload}>Discard draft and reload</Button></div>
      </div>}
      {action.status.message && <p className="error" role="alert">
        {action.status.fields.fields?.[0] ?? action.status.fields.layout?.[0] ?? action.status.message}
      </p>}
      <div className="row">
        <Button type="submit" disabled={action.pending || conflict || !!newField} aria-busy={action.pending}>Save changes</Button>
      </div>
    </form>
  </>;
}
