import { useId, useLayoutEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { Community } from "@folkstead/contracts/community";
import { requiredProfileCountsSchema } from "#profile-dates/contracts";
import type { ProfileDateSettings } from "#profile-dates/contracts";
import { Button, InlineError, PageHeader, SectionHeading, Segmented } from "@folkstead/ui/controls";
import { ModalDialog } from "@folkstead/ui/modal-dialog";
import { SaveBar, UnsavedChangesGuard } from "@folkstead/ui/unsaved-changes";
import { accessDenied, api, useLoad } from "#platform/web";
import { moveBy, updateFieldOrder, updateSection, updateSubsection } from "./profile-date-layout";
import type { DateField, DateLayout, DateSection, DateSubsection, NewField, SettingsField } from "./profile-date-layout";
import { DateDragCanvas, DateToolbox, templateKind, useDateCanvasMotion, widgetLabels } from "./profile-date-drag";
import type { DatePlacement, WidgetKind } from "./profile-date-drag";
import { newOption, optionsError } from "./choice-options-editor";
import type { ChoiceOptionDraft } from "./choice-options-editor";
import { FieldEditor, FieldInspector, GroupEditor, saveOnEnter } from "./profile-date-inspector";
import { SettingsPreview } from "./profile-date-preview";
import { FieldList, GroupHeader, groupName } from "./profile-date-structure";
import type { PendingField, Selection } from "./profile-date-structure";
import { useSettingsDraft } from "./use-profile-date-settings";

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

function insertBefore(ids: string[], id: string, before: string | null) {
  const index = before === null ? -1 : ids.indexOf(before);
  return index < 0 ? [...ids, id] : [...ids.slice(0, index), id, ...ids.slice(index)];
}

export function ProfileDateSettingsPage(props: { community: Community; initial: ProfileDateSettings }) {
  return <SettingsForm key={props.community.id} {...props} />;
}

function SettingsForm({ community, initial }: { community: Community; initial: ProfileDateSettings }) {
  const { draft, setDraft, lastSaved, validateNames, conflict, unavailable, markUnavailable, action, path, save, persist, reload, discard } = useSettingsDraft(community.id, initial);
  const [selection, setSelection] = useState<Selection>();
  const [newField, setNewField] = useState<PendingField>();
  const [invalidName, setInvalidName] = useState(false);
  const [announcement, announce] = useState("");
  const [view, setView] = useState<"edit" | "preview">("edit");
  const [focusTarget, setFocusTarget] = useState<{ id: string }>();
  const focused = useRef<{ id: string }>();
  const prefix = useId();
  const motion = useDateCanvasMotion();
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
  const dirty = draft !== lastSaved || !!newField;
  const inspectorOpen = !!newField || (!!selectedField && !!fieldContainer) || !!selectedGroup;
  const dragDisabled = !!newField || action.pending;
  const savedSelected = lastSaved.fields.find(({ id }) => id === selectedField?.id);
  const counted = !newField && !!savedSelected?.required && !savedSelected.archived;
  const counts = useLoad((signal) => api(path.replace("/settings", "/required-counts"), requiredProfileCountsSchema, { signal, cache: "no-store" }), {
    key: community.id + ":" + lastSaved.revision, enabled: counted,
    onError: (error) => {
      if (accessDenied(error)) markUnavailable();
    },
  });

  // The fieldset disables its controls while a save is pending, so focus waits until the save finishes.
  useLayoutEffect(() => {
    if (!focusTarget || action.pending || focusTarget === focused.current) return;
    focused.current = focusTarget;
    const target = document.getElementById(prefix + focusTarget.id);
    const disclosure = target?.closest("details");
    if (disclosure) disclosure.open = true;
    target?.focus();
  }, [focusTarget, prefix, action.pending]);

  function focus(id: string) {
    setFocusTarget({ id });
  }

  function inspect(kind: Selection["kind"], id: string) {
    if (newField) return;
    setSelection({ kind, id });
    focus("inspect-name");
  }

  /** Opens an item's popup from the editor: an error from an earlier save does not belong in it. */
  function openInspector(kind: Selection["kind"], id: string) {
    if (!conflict && !newField) action.setStatus({ message: "", fields: {} });
    inspect(kind, id);
  }

  function startAdd(placement: DatePlacement, launcher: string, kind: WidgetKind) {
    if (dragDisabled) return;
    if (!conflict) action.setStatus({ message: "", fields: {} });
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
    persist({
      ...draft, fields: [...draft.fields, field],
      layout: updateFieldOrder(draft.layout, container, (ids) => insertBefore(ids, field.id, before)),
    }, { onInvalid: ({ kind, id }) => inspect(kind, id), focus, onSaved: () => {
      motion.capture();
      setNewField(undefined);
      setSelection(undefined);
      announce(`${field.name} added to ${creationContainer?.name}.`);
      focus(field.id);
    } });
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
    setSelection(undefined);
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

  function archiveField(field: SettingsField, container: string) {
    changeArchiveStatus(field, container, true);
  }

  /** What the popup's Save does once the server has accepted the change: close it and return focus to the item. */
  function saveOptions(target: Selection | undefined) {
    return { onInvalid: ({ kind, id }: Selection) => inspect(kind, id), focus, onSaved: () => {
      setSelection(undefined);
      if (target) focus(target.id);
    } };
  }

  function addGroup(parent?: DateSection) {
    const group = { id: crypto.randomUUID(), name: parent ? "New subsection" : "New section", fieldIds: [] };
    changeLayout((current) => parent
      ? updateSection(current, parent.id, (section) => ({ ...section, subsections: [...section.subsections, group] }))
      : { ...current, sections: [...current.sections, { ...group, icon: null, subsections: [] }] });
    inspect("group", group.id);
  }

  function cancelAdd() {
    motion.capture();
    setNewField(undefined);
    if (newField) focus(newField.launcher);
  }

  function closeInspector() {
    if (selection) focus(selection.id);
    setSelection(undefined);
  }

  function moveInPlace(name: string, id: string, index: number, offset: -1 | 1, apply: () => void) {
    apply();
    announce(`${name} moved to position ${index + offset + 1}.`);
    focus(id);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    save(event, { blocked: !!newField, onInvalid: ({ kind, id }) => inspect(kind, id), focus });
  }

  function reloadLatest() {
    reload(() => {
      setNewField(undefined);
      setSelection(undefined);
      announce("Latest profile fields loaded.");
      focus("add-date");
    });
  }

  function discardChanges() {
    discard();
    setNewField(undefined);
    setSelection(undefined);
    announce("Changes discarded.");
    focus("add-date");
  }

  function renderFields(ids: string[], container: string) {
    return <FieldList ids={ids} container={container} definitions={definitions} pending={newField} selection={selection} prefix={prefix}
      disabled={dragDisabled} onInspect={(id) => openInspector("field", id)}
      onMove={({ id, name, container: parentId, index, offset }) => moveInPlace(name, id, index, offset, () => {
        changeLayout((current) => updateFieldOrder(current, parentId, (order) => moveBy(order, index, offset)));
      })} />;
  }

  function renderHeader(group: DateSubsection, index: number, count: number, onMove: (offset: -1 | 1) => void, parent?: DateSection) {
    return <GroupHeader group={group} parent={parent} index={index} count={count} prefix={prefix}
      selected={selection?.kind === "group" && selection.id === group.id && !newField} locked={!!newField} disabled={dragDisabled}
      onInspect={() => openInspector("group", group.id)}
      onMove={(offset) => moveInPlace(groupName(group, parent), group.id, index, offset, () => onMove(offset))}
      onAdd={(kind) => startAdd({ container: group.id, before: null }, "add:" + group.id, kind)} />;
  }

  const conflictMessage = conflict ? <>
    <InlineError tabIndex={-1} id={prefix + "conflict"}>
      Profile fields changed since you opened them. Your draft is still here.
    </InlineError>
    <div><Button type="button" variant="secondary" disabled={action.pending} onClick={reloadLatest}>Discard draft and reload</Button></div>
  </> : null;
  const errorMessage = action.status.message ? <InlineError>
    {action.status.fields.fields?.[0] ?? action.status.fields.layout?.[0] ?? action.status.message}
  </InlineError> : null;
  // The popup shows save errors beside its own buttons, so the page's bar leaves them out while it is open.
  const saveMessages = <>{conflictMessage}{errorMessage}</>;

  if (unavailable) return <PageHeader title="This page is unavailable." ancestors={[]}>It may have been removed, or you may not have access to it.</PageHeader>;
  return <>
    <PageHeader eyebrow={community.name} title="Profile Fields" actions={<Segmented label="View" value={view} onChange={setView}
      options={[{ value: "edit", label: "Edit" }, { value: "preview", label: "Preview" }]} />}>
      Choose the fields members of {community.name} can add to their profiles.
    </PageHeader>
    <form className="stack" onSubmit={submit} aria-busy={action.pending} data-release-editing={dirty || action.pending || undefined} noValidate>
      <UnsavedChangesGuard when={dirty}>Your changes to Profile Fields haven’t been saved.</UnsavedChangesGuard>
      <fieldset className="form-stack min-w-0" disabled={action.pending}>
        <DateDragCanvas onDrop={dropField} onDragStart={motion.stop} announce={announce}>
          <div className="date-settings-layout" hidden={view === "preview"}>
            <section ref={motion.scope} className="date-stack" aria-labelledby={prefix + "structure"}>
              <header className="row spread date-structure-header">
                <SectionHeading><h2 id={prefix + "structure"}>Fields and Sections</h2></SectionHeading>
                <button type="button" className="date-text-button" disabled={dragDisabled} onClick={() => addGroup()}>Add section</button>
              </header>
              <DateToolbox ids={{
                date: prefix + "add-date", text: prefix + "add-text", link: prefix + "add-link", choice: prefix + "add-choice",
                phone: prefix + "add-phone", email: prefix + "add-email",
              }} disabled={dragDisabled} onAdd={(kind) => startAdd({
                container: selectedGroup?.group.id ?? fieldContainer?.id ?? firstSection?.id ?? "", before: null,
              }, "add-" + kind, kind)} />
              {layout.sections.map((section, index) => <section className="date-group panel" aria-label={groupName(section)} key={section.id}>
                {renderHeader(section, index, layout.sections.length, (offset) => {
                  changeLayout((current) => ({ ...current, sections: moveBy(current.sections, index, offset) }));
                })}
                {renderFields(section.fieldIds, section.id)}
                {section.subsections.map((subsection, subIndex) => <section className="date-subgroup"
                  aria-label={groupName(subsection, section)} key={subsection.id}>
                  {renderHeader(subsection, subIndex, section.subsections.length, (offset) => {
                    changeLayout((current) => updateSection(current, section.id,
                      (item) => ({ ...item, subsections: moveBy(item.subsections, subIndex, offset) })));
                  }, section)}
                  {renderFields(subsection.fieldIds, subsection.id)}
                </section>)}
              </section>)}
              {archivedFields.length > 0 && <details className="date-archive panel">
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
          </div>
        </DateDragCanvas>
        {inspectorOpen && <ModalDialog wide labelledBy={prefix + "inspector-title"} onClose={() => {
          if (action.pending) return;
          if (newField) cancelAdd();
          else closeInspector();
        }}>
          {newField && <div className="form-stack" onKeyDown={saveOnEnter(addField)}>
            <FieldInspector prefix={prefix} pending={newField} selectedField={undefined} fieldContainer={undefined}
              creationContainerName={creationContainer?.name} savedField={undefined} showErrors={invalidName} counted={false} counts={counts}
              destinations={destinations} onPendingChange={setNewField} onChangeField={changeField} onChangeSharing={changeSharing}
              onChangeOptions={changeOptions} onAdd={addField} onCancel={cancelAdd} onMoveField={() => undefined} onArchive={() => undefined}
              locked={false} pendingSave={action.pending} messages={saveMessages} actions={null} />
          </div>}
          {!newField && selectedField && fieldContainer && <FieldEditor key={selectedField.id} field={selectedField} prefix={prefix}
            fieldContainer={fieldContainer} savedField={savedSelected} validateNames={validateNames} counted={counted} counts={counts}
            destinations={destinations} saving={action.pending} messages={saveMessages} onDiscard={closeInspector}
            onSave={(field) => persist({ ...draft, fields: draft.fields.map((item) => item.id === field.id ? field : item) }, saveOptions(selection))}
            onMoveField={(field, source, container) => moveField(field, source, { container, before: null })}
            onArchive={archiveField} />}
          {!newField && selectedGroup && <GroupEditor key={selectedGroup.group.id} group={selectedGroup.group} parent={selectedGroup.parent}
            layout={layout} prefix={prefix} validateNames={validateNames} saving={action.pending} messages={saveMessages}
            changeLayout={changeLayout} onAddSubsection={addGroup} onDiscard={closeInspector}
            onSave={({ name, icon }) => persist({
              ...draft, layout: updateSection(layout, selectedGroup.parent?.id ?? selectedGroup.group.id, (section) => selectedGroup.parent
                ? updateSubsection(section, selectedGroup.group.id, (subsection) => ({ ...subsection, name }))
                : { ...section, name, icon }),
            }, saveOptions(selection))}
            onRemoved={(message, focusId) => {
              setSelection(undefined);
              announce(message);
              focus(focusId);
            }} />}
        </ModalDialog>}
      </fieldset>
      <SaveBar dirty={dirty} pending={action.pending} saveDisabled={conflict || !!newField} onDiscard={discardChanges}>
        {!inspectorOpen && conflictMessage}
        {!inspectorOpen && errorMessage}
      </SaveBar>
      <p className="sr-only" role="status">{announcement}</p>
    </form>
    {/* After the form, not inside it: the sample Edit Profile form is a form of its own. */}
    <div className="date-preview-pane" hidden={view === "edit"}>
      <SettingsPreview community={community} draft={draft} />
    </div>
  </>;
}
