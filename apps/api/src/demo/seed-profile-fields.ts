import { randomUUID } from "node:crypto";
import * as schema from "../db/schema.js";
import type { ChoiceExample, DemoCommunity } from "./demo-communities.js";
import { demoTimeZone } from "./demo-content.js";
import type { SeededDateField, Transaction } from "./demo-content.js";

/**
 * Seeds a community's profile sections, fields, and Choice options, with the example members' text, link, and choice
 * entries. Returns the date fields by name for the dated entries. A community that already has profile settings is
 * left as it is.
 */
export function seedProfileFields(tx: Transaction, communityId: string, { mainDates, nestedDate, choices = [], about }: DemoCommunity, members: ReadonlyMap<string, string> = new Map()) {
  const seeded = new Map<string, SeededDateField>();
  const result = tx.insert(schema.profileDateSettings).values({ communityId, revision: 1 })
    .onConflictDoNothing({ target: schema.profileDateSettings.communityId }).run();
  if (!result.changes) return seeded;
  const datesSectionId = randomUUID();
  if (mainDates.length || choices.length) tx.insert(schema.profileDateSection).values({ id: datesSectionId, communityId, name: "Dates", position: 0 }).run();
  const rows = mainDates.map((field, position) => ({
    ...field, id: randomUUID(), communityId, sectionId: datesSectionId, type: "date" as const, sharing: field.sharing ?? "selected-or-community", helpText: "", archived: false, position,
  }));
  if (rows.length) tx.insert(schema.profileDateField).values(rows).run();
  for (const { name, id, format, sharing = "selected-or-community" } of rows) seeded.set(name, { id, format, sharing });
  function seedField(sectionId: string, position: number, field: Pick<typeof schema.profileDateField.$inferInsert, "type" | "format" | "name" | "helpText">) {
    const fieldId = randomUUID();
    tx.insert(schema.profileDateField).values({ ...field, id: fieldId, communityId, sectionId, archived: false, sharing: "community-visible", position }).run();
    return fieldId;
  }
  function seedEntry(fieldId: string, displayName: string, shared: boolean, value: string | null) {
    const membershipId = members.get(displayName);
    if (membershipId) tx.insert(schema.profileDateEntry).values({ communityId, membershipId, fieldId, value, shared, version: 1 }).run();
    return membershipId;
  }
  function seedChoice(sectionId: string, position: number, choice: ChoiceExample) {
    const fieldId = seedField(sectionId, position, { type: "choice", name: choice.name, helpText: choice.helpText, format: choice.selection });
    const optionIds = new Map(choice.options.map((label) => [label, randomUUID()]));
    for (const [optionPosition, [label, id]] of [...optionIds].entries()) {
      tx.insert(schema.profileFieldOption).values({ id, communityId, fieldId, label, position: optionPosition }).run();
    }
    for (const [displayName, pick] of Object.entries(choice.picks)) {
      const membershipId = seedEntry(fieldId, displayName, pick.shared, null);
      if (!membershipId) continue;
      for (const label of pick.options) {
        const optionId = optionIds.get(label);
        if (optionId) tx.insert(schema.profileFieldChoice).values({ communityId, membershipId, fieldId, optionId }).run();
      }
    }
  }
  choices.forEach((choice, index) => seedChoice(datesSectionId, mainDates.length + index, choice));
  let sections = mainDates.length || choices.length ? 1 : 0;
  if (about) {
    const aboutId = randomUUID();
    tx.insert(schema.profileDateSection).values({ id: aboutId, communityId, name: "About", icon: "info", position: sections++ }).run();
    let position = 0;
    for (const text of about.texts) {
      const fieldId = seedField(aboutId, position++, { type: "text", name: text.name, helpText: text.helpText, format: text.format });
      for (const [displayName, { value, shared }] of Object.entries(text.values)) seedEntry(fieldId, displayName, shared, value);
    }
    for (const link of about.links) {
      const fieldId = seedField(aboutId, position++, { type: "link", name: link.name, helpText: link.helpText, format: "https" });
      for (const [displayName, { value, shared }] of Object.entries(link.values)) seedEntry(fieldId, displayName, shared, value);
    }
    for (const choice of about.choices) seedChoice(aboutId, position++, choice);
  }
  if (nestedDate) {
    const sectionId = randomUUID();
    const subsectionId = randomUUID();
    tx.insert(schema.profileDateSection).values({ id: sectionId, communityId, name: nestedDate.section, icon: nestedDate.icon, position: sections++ }).run();
    tx.insert(schema.profileDateSection).values({ id: subsectionId, communityId, parentId: sectionId, name: nestedDate.subsection, position: 0 }).run();
    const nestedId = randomUUID();
    tx.insert(schema.profileDateField).values({ ...nestedDate.field, id: nestedId, communityId, sectionId: subsectionId, type: "date" as const, sharing: nestedDate.field.sharing ?? "selected-or-community",
      helpText: "", archived: false, position: 0 }).run();
    const { name, format, sharing = "selected-or-community" } = nestedDate.field;
    seeded.set(name, { id: nestedId, format, sharing });
  }
  return seeded;
}

const dayMs = 24 * 3_600_000;

/**
 * Chooses the community's celebrated date (seedCommunity turns the feature on) and records one member's consent, with a date whose first week
 * ends today in the community's zone. Nothing is posted here: Chat's publisher posts the card once it is due, from 9:00
 * that day and within the hour of the seed, as it does for a member who consents in the app. The member must not
 * already have a value for the field.
 */
export function seedCelebration(
  tx: Transaction, now: Date, communityId: string, { celebration }: DemoCommunity,
  members: ReadonlyMap<string, string>, fields: ReadonlyMap<string, SeededDateField>,
) {
  if (!celebration) return;
  const field = fields.get(celebration.field);
  const membershipId = members.get(celebration.member);
  if (!field || field.format !== "full-date" || !membershipId) throw new Error("Unknown demo celebration " + celebration.field + " for " + celebration.member);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: demoTimeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const start = new Date(Date.parse(today + "T00:00:00Z") - 7 * dayMs).toISOString().slice(0, 10);
  tx.insert(schema.profileCelebrationSettings).values({ communityId, fieldId: field.id }).run();
  tx.insert(schema.profileDateEntry).values({ communityId, membershipId, fieldId: field.id, value: start, shared: true, version: 1 }).run();
  tx.insert(schema.profileCelebrationConsent).values({ communityId, membershipId, fieldId: field.id, consentedAt: now }).run();
}
