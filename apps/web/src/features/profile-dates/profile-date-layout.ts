import type { ProfileDateSettings } from "@folkstead/contracts/profile-dates";

export type SettingsField = ProfileDateSettings["fields"][number];
export type DateField = Extract<SettingsField, { type: "date" }>;
export type ChoiceField = Extract<SettingsField, { type: "choice" }>;
export type TextField = Extract<SettingsField, { type: "text" }>;
type WithoutIdentity<T> = T extends unknown ? Omit<T, "id" | "archived"> : never;
export type NewField = WithoutIdentity<SettingsField>;
export type DateLayout = ProfileDateSettings["layout"];
export type DateSection = DateLayout["sections"][number];
export type DateSubsection = DateSection["subsections"][number];

export const defaultSectionName = "Dates";

/** A community always has a section, so an empty layout starts with one the owner can rename. */
export function withDefaultSection(settings: ProfileDateSettings): ProfileDateSettings {
  if (settings.layout.sections.length > 0) return settings;
  const section: DateSection = { id: crypto.randomUUID(), name: defaultSectionName, icon: null, fieldIds: [], subsections: [] };
  return { ...settings, layout: { sections: [section] } };
}

export function moveBy<T>(items: T[], index: number, offset: -1 | 1) {
  const item = items[index];
  const destination = index + offset;
  if (item === undefined || destination < 0 || destination >= items.length) return items;
  const next = items.slice();
  next.splice(index, 1);
  next.splice(destination, 0, item);
  return next;
}

export function updateSection(layout: DateLayout, id: string, update: (section: DateSection) => DateSection): DateLayout {
  return { ...layout, sections: layout.sections.map((section) => section.id === id ? update(section) : section) };
}

export function updateSubsection(section: DateSection, id: string, update: (subsection: DateSubsection) => DateSubsection): DateSection {
  return { ...section, subsections: section.subsections.map((subsection) => subsection.id === id ? update(subsection) : subsection) };
}

export function updateFieldOrder(layout: DateLayout, container: string, update: (ids: string[]) => string[]): DateLayout {
  return {
    sections: layout.sections.map((section) => section.id === container
      ? { ...section, fieldIds: update(section.fieldIds) }
      : updateSubsection(section, container, (subsection) => ({ ...subsection, fieldIds: update(subsection.fieldIds) }))),
  };
}

/** The section that takes a removed section's dates: the one above it, or the next one when it was first. */
export function sectionReceiver(layout: DateLayout, section: DateSection): DateSection | undefined {
  const index = layout.sections.findIndex(({ id }) => id === section.id);
  return index < 0 ? undefined : layout.sections[index > 0 ? index - 1 : 1];
}

export function removeSection(layout: DateLayout, section: DateSection): DateLayout {
  const receiver = sectionReceiver(layout, section);
  if (!receiver) return layout;
  const moved = [...section.fieldIds, ...section.subsections.flatMap(({ fieldIds }) => fieldIds)];
  return {
    sections: layout.sections.filter(({ id }) => id !== section.id)
      .map((item) => item.id === receiver.id ? { ...item, fieldIds: [...item.fieldIds, ...moved] } : item),
  };
}

export function removeSubsection(section: DateSection, subsection: DateSubsection): DateSection {
  return {
    ...section,
    fieldIds: [...section.fieldIds, ...subsection.fieldIds],
    subsections: section.subsections.filter(({ id }) => id !== subsection.id),
  };
}
