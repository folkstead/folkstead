import type { ProfileDateSettings } from "../../../../../libs/contracts/src/profile-dates";

export type SettingsField = ProfileDateSettings["fields"][number];
export type DateField = Extract<SettingsField, { type: "date" }>;
export type ChoiceField = Extract<SettingsField, { type: "choice" }>;
export type NewField = Omit<DateField, "id" | "archived"> | Omit<ChoiceField, "id" | "archived">;
export type DateLayout = ProfileDateSettings["layout"];
export type DateSection = DateLayout["sections"][number];
export type DateSubsection = DateSection["subsections"][number];

export const mainList = "main";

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
  if (container === mainList) return { ...layout, fieldIds: update(layout.fieldIds) };
  return {
    ...layout,
    sections: layout.sections.map((section) => section.id === container
      ? { ...section, fieldIds: update(section.fieldIds) }
      : updateSubsection(section, container, (subsection) => ({ ...subsection, fieldIds: update(subsection.fieldIds) }))),
  };
}

export function removeSection(layout: DateLayout, section: DateSection): DateLayout {
  return {
    fieldIds: [...layout.fieldIds, ...section.fieldIds, ...section.subsections.flatMap(({ fieldIds }) => fieldIds)],
    sections: layout.sections.filter(({ id }) => id !== section.id),
  };
}

export function removeSubsection(section: DateSection, subsection: DateSubsection): DateSection {
  return {
    ...section,
    fieldIds: [...section.fieldIds, ...subsection.fieldIds],
    subsections: section.subsections.filter(({ id }) => id !== subsection.id),
  };
}
