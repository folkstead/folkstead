import { BadRequestException, ConflictException, Inject, Injectable } from "@nestjs/common";
import { and, asc, eq, inArray, isNotNull, ne, notInArray, sql } from "drizzle-orm";
import {
  allowsCommunityMembers, allowsSelectedMembers, deleteProfileDateEntrySchema, isProfileDateValue, putProfileChoiceEntrySchema, putProfileDateEntrySchema, updateProfileDateSettingsSchema,
} from "../../../../libs/contracts/src/profile-dates.js";
import type {
  ProfileDateSettings, ProfileField, ProfileSectionIcon, SelfProfileDates, SharedMemberProfile, UpdateProfileDateSettings,
} from "../../../../libs/contracts/src/profile-dates.js";
import { activeCommunityMember, MembershipGuard, missingCommunity } from "../communities/membership.guard.js";
import { DATABASE } from "../db/database.js";
import type { AppDatabase } from "../db/database.js";
import {
  membership, profileDateEntry, profileDateField, profileDateGrant, profileDateSection, profileDateSettings, profileFieldOption, user,
} from "../db/schema.js";
import { clearFieldGrants, replaceGrants, requireAvailableRecipients } from "./profile-date-grants.js";
import type { Transaction } from "./profile-date-grants.js";
import { readChoices, readOptions, replaceChoices, requireFieldOptions, saveOptions } from "./profile-field-choices.js";
import type { ChoiceOption } from "./profile-field-choices.js";
import { validation } from "../validation.js";

const nameCollator = new Intl.Collator(undefined, { sensitivity: "base" });
type Layout = ProfileDateSettings["layout"];
const emptyLayout: Layout = { fieldIds: [], sections: [] };

function settingsError(field: "fields" | "layout", message: string) {
  return new BadRequestException({ code: "INVALID_INPUT", fieldErrors: { [field]: [message] } });
}

function visibleLayout(layout: Layout, fieldIds: Set<string>): Layout {
  const visibleFields = (ids: string[]) => ids.filter((id) => fieldIds.has(id));
  return {
    fieldIds: visibleFields(layout.fieldIds),
    sections: layout.sections.map((section) => ({
      ...section,
      fieldIds: visibleFields(section.fieldIds),
      subsections: section.subsections.map((subsection) => ({
        ...subsection, fieldIds: visibleFields(subsection.fieldIds),
      })).filter((subsection) => subsection.fieldIds.length > 0),
    })).filter((section) => section.fieldIds.length > 0 || section.subsections.length > 0),
  };
}

/** Narrows a stored row to the contract union; a row that breaks the type rules is corrupt data. */
function toField(
  row: typeof profileDateField.$inferSelect, options: ChoiceOption[],
): ProfileField {
  const { id, name, helpText, archived, sharing, format } = row;
  if (row.type === "choice") {
    if (sharing !== "community-visible") throw new Error("A choice field must be Community Visible.");
    return { id, type: "choice", name, helpText, archived, sharing, options };
  }
  if (sharing === "community-visible" || format === "multiple") throw new Error("A date field cannot be a choice field.");
  return { id, type: "date", name, helpText, archived, sharing, format };
}

type Change = { expectedRevision: number; expectedVersion: number } & (
  | { kind: "clear" }
  | { kind: "date"; value: string; shared: boolean; recipientIds: string[] }
  | { kind: "choice"; optionIds: string[]; shared: boolean }
);

/** The stored field type picks the schema, so each type rejects the other's keys. */
function parseChange(type: "date" | "choice", action: "save" | "clear", body: unknown): Change {
  if (action === "clear") {
    const { expectedRevision, expectedVersion } = validation(deleteProfileDateEntrySchema, body);
    return { kind: "clear", expectedRevision, expectedVersion };
  }
  if (type === "choice") {
    const { expectedRevision, expectedVersion, optionIds, shared } = validation(putProfileChoiceEntrySchema, body);
    return { kind: "choice", expectedRevision, expectedVersion, optionIds, shared };
  }
  const { expectedRevision, expectedVersion, value, shared, recipientIds } = validation(putProfileDateEntrySchema, body);
  return { kind: "date", expectedRevision, expectedVersion, value, shared, recipientIds };
}

function entryStale() {
  return new ConflictException({ code: "PROFILE_DATE_ENTRY_STALE", message: "Refresh your profile fields and review your changes." });
}

function layoutRows(communityId: string, { fields, layout }: UpdateProfileDateSettings) {
  const definitions = new Map(fields.map((field) => [field.id, field]));
  if (definitions.size !== fields.length) throw settingsError("fields", "Use a unique ID for each field.");

  const sections: (typeof profileDateSection.$inferInsert)[] = [];
  const sectionIds = new Set<string>();
  const placements = new Map<string, { sectionId: string | null; position: number }>();
  function placeFields(fieldIds: string[], sectionId: string | null) {
    fieldIds.forEach((id, position) => {
      if (definitions.get(id)?.archived !== false || placements.has(id)) {
        throw settingsError("layout", "Place each active field exactly once.");
      }
      placements.set(id, { sectionId, position });
    });
  }

  function placeSection(section: { id: string; name: string; fieldIds: string[]; icon?: ProfileSectionIcon | null }, position: number, parentId: string | null) {
    if (sectionIds.has(section.id) || definitions.has(section.id)) {
      throw settingsError("layout", "Use a unique ID for each section.");
    }
    sectionIds.add(section.id);
    const { id, name, icon = null } = section;
    sections.push({ id, communityId, name, icon, parentId, position });
    placeFields(section.fieldIds, id);
  }

  placeFields(layout.fieldIds, null);
  layout.sections.forEach((section, position) => {
    placeSection(section, position, null);
    section.subsections.forEach((subsection, order) => placeSection(subsection, order, section.id));
  });
  if (fields.some(({ id, archived }) => !archived && !placements.has(id))) {
    throw settingsError("layout", "Place each active field exactly once.");
  }
  return { definitions, sections, sectionIds: [...sectionIds], placements };
}

@Injectable()
export class ProfileDatesService {
  constructor(
    @Inject(DATABASE) private readonly db: AppDatabase,
    @Inject(MembershipGuard) private readonly memberships: MembershipGuard,
  ) {}

  settings(accountId: string, communityId: string): ProfileDateSettings {
    return this.db.transaction((tx) => {
      this.memberships.require(accountId, communityId, "owner");
      return this.readSettings(tx, communityId);
    });
  }

  updateSettings(accountId: string, communityId: string, body: unknown): ProfileDateSettings {
    return this.db.transaction((tx) => {
      this.memberships.require(accountId, communityId, "owner");
      const input = validation(updateProfileDateSettingsSchema, body);
      const current = this.readSettings(tx, communityId);
      if (current.revision !== input.expectedRevision) {
        throw new ConflictException({ code: "PROFILE_DATE_SETTINGS_STALE", message: "Refresh your profile fields and review your changes." });
      }
      const { definitions, sections, sectionIds, placements } = layoutRows(communityId, input);
      for (const field of current.fields) {
        const proposed = definitions.get(field.id);
        if (!proposed) throw settingsError("fields", "Archive saved fields instead of removing them.");
        if (proposed.type !== field.type) throw settingsError("fields", "A saved field’s type cannot change.");
        if (proposed.type === "date" && field.type === "date" && proposed.format !== field.format) {
          throw settingsError("fields", "A saved date’s format cannot change.");
        }
      }

      const optionOwners = new Map<string, string>();
      for (const field of input.fields) {
        if (field.type !== "choice") continue;
        for (const { id } of field.options) {
          if (optionOwners.has(id) || definitions.has(id)) throw settingsError("fields", "Use IDs belonging to this community.");
          optionOwners.set(id, field.id);
        }
      }

      const submittedIds = [...definitions.keys(), ...sectionIds];
      const foreignField = tx.select({ id: profileDateField.id }).from(profileDateField)
        .where(and(ne(profileDateField.communityId, communityId), inArray(profileDateField.id, submittedIds))).get();
      const foreignSection = tx.select({ id: profileDateSection.id }).from(profileDateSection)
        .where(and(ne(profileDateSection.communityId, communityId), inArray(profileDateSection.id, submittedIds))).get();
      if (foreignField || foreignSection) throw settingsError("layout", "Use IDs belonging to this community.");
      const knownOptions = optionOwners.size === 0 ? [] : tx.select().from(profileFieldOption)
        .where(inArray(profileFieldOption.id, [...optionOwners.keys()])).all();
      if (knownOptions.some(({ id, communityId: owner, fieldId }) => owner !== communityId || optionOwners.get(id) !== fieldId)) {
        throw settingsError("fields", "Use IDs belonging to this community.");
      }

      const revision = current.revision + 1;
      tx.insert(profileDateSettings).values({ communityId, revision })
        .onConflictDoUpdate({ target: profileDateSettings.communityId, set: { revision } }).run();
      for (const section of sections) {
        const { name, icon, parentId, position } = section;
        tx.insert(profileDateSection).values(section).onConflictDoUpdate({
          target: profileDateSection.id, set: { name, icon, parentId, position },
        }).run();
      }
      for (const field of input.fields) {
        const { id, type, name, helpText, archived, sharing } = field;
        const format = field.type === "date" ? field.format : "multiple";
        const { sectionId, position } = placements.get(field.id) ?? { sectionId: null, position: 0 };
        tx.insert(profileDateField).values({ id, type, format, name, helpText, archived, sharing, communityId, sectionId, position })
          .onConflictDoUpdate({
            target: profileDateField.id, set: { name, helpText, archived, sharing, sectionId, position },
          }).run();
        if (field.type === "choice") saveOptions(tx, communityId, field.id, field.options);
      }
      tx.delete(profileDateSection).where(and(
        eq(profileDateSection.communityId, communityId), notInArray(profileDateSection.id, sectionIds),
      )).run();

      const noCommunity = input.fields.filter((field) => field.archived || !allowsCommunityMembers(field.sharing)).map((field) => field.id);
      tx.update(profileDateEntry).set({ shared: false, version: sql`${profileDateEntry.version} + 1` })
        .where(and(
          eq(profileDateEntry.communityId, communityId), eq(profileDateEntry.shared, true),
          inArray(profileDateEntry.fieldId, noCommunity),
        )).run();
      clearFieldGrants(tx, communityId, input.fields
        .filter((field) => field.archived || !allowsSelectedMembers(field.sharing)).map((field) => field.id));
      return this.readSettings(tx, communityId);
    }, { behavior: "immediate" });
  }

  self(accountId: string, communityId: string): SelfProfileDates {
    return this.db.transaction((tx) => {
      const { membership: actor } = this.memberships.require(accountId, communityId);
      const { revision, fields, layout } = this.readSettings(tx, communityId);
      const entries = tx.select().from(profileDateEntry).where(and(
        eq(profileDateEntry.communityId, communityId), eq(profileDateEntry.membershipId, actor.id),
      )).all();
      const byField = new Map(entries.map((entry) => [entry.fieldId, entry]));
      const choices = readChoices(tx, communityId, actor.id);
      const recipients = tx.select({
        fieldId: profileDateGrant.fieldId, membershipId: membership.id, displayName: membership.displayName,
      }).from(profileDateGrant).innerJoin(membership, and(
        eq(membership.communityId, profileDateGrant.communityId), eq(membership.id, profileDateGrant.recipientId),
      )).where(and(eq(profileDateGrant.communityId, communityId), eq(profileDateGrant.membershipId, actor.id))).all()
        .sort((a, b) => nameCollator.compare(a.displayName, b.displayName) || a.membershipId.localeCompare(b.membershipId));
      const activeFields: SelfProfileDates["fields"] = [];
      const inactiveEntries: SelfProfileDates["inactiveEntries"] = [];
      for (const field of fields) {
        const entry = byField.get(field.id);
        if (field.type === "choice") {
          const picked = choices.get(field.id) ?? new Set<string>();
          const selected = field.options.filter(({ id }) => picked.has(id));
          const { archived, options, ...rest } = field;
          if (!archived) {
            activeFields.push({
              ...rest, options, selectedOptionIds: selected.map(({ id }) => id),
              shared: (entry?.shared ?? false) && selected.length > 0, version: entry?.version ?? 0,
            });
          } else if (entry && selected.length > 0) {
            inactiveEntries.push({
              id: field.id, name: field.name, helpText: field.helpText, type: "choice",
              choices: selected.map(({ label }) => label), version: entry.version,
            });
          }
          continue;
        }
        const { archived, sharing, ...rest } = field;
        if (!archived) {
          activeFields.push({
            ...rest, sharing, value: entry?.value ?? null,
            shared: allowsCommunityMembers(sharing) && (entry?.shared ?? false), version: entry?.version ?? 0,
            recipients: allowsSelectedMembers(sharing)
              ? recipients.filter((recipient) => recipient.fieldId === field.id)
                .map(({ membershipId, displayName }) => ({ membershipId, displayName }))
              : [],
          });
        } else if (entry && entry.value !== null) {
          inactiveEntries.push({ ...rest, value: entry.value, version: entry.version });
        }
      }
      return {
        revision, membershipId: actor.id, displayName: actor.displayName,
        fields: activeFields, layout: activeFields.length ? layout : emptyLayout, inactiveEntries,
      };
    });
  }

  shared(accountId: string, communityId: string, membershipId: string): SharedMemberProfile {
    return this.db.transaction((tx) => {
      const { membership: viewer } = this.memberships.require(accountId, communityId);
      const subject = tx.select({ displayName: membership.displayName }).from(membership)
        .innerJoin(user, eq(user.id, membership.accountId)).where(and(
          eq(membership.communityId, communityId), eq(membership.id, membershipId), activeCommunityMember(),
        )).get();
      if (!subject) throw missingCommunity();
      const { layout, fields: definitions } = this.readSettings(tx, communityId);
      const rows = tx.select({
        id: profileDateField.id, name: profileDateField.name, format: profileDateField.format, value: profileDateEntry.value,
        shared: profileDateEntry.shared, sharing: profileDateField.sharing, granted: profileDateGrant.recipientId,
      }).from(profileDateEntry).innerJoin(profileDateField, and(
        eq(profileDateField.communityId, profileDateEntry.communityId), eq(profileDateField.id, profileDateEntry.fieldId),
      )).leftJoin(profileDateGrant, and(
        eq(profileDateGrant.communityId, profileDateEntry.communityId), eq(profileDateGrant.membershipId, profileDateEntry.membershipId),
        eq(profileDateGrant.fieldId, profileDateEntry.fieldId), eq(profileDateGrant.recipientId, viewer.id),
      )).where(and(
        eq(profileDateEntry.communityId, communityId), eq(profileDateEntry.membershipId, membershipId),
        eq(profileDateField.archived, false), eq(profileDateField.type, "date"), isNotNull(profileDateEntry.value),
      )).all();
      const fields: SharedMemberProfile["fields"] = [];
      for (const { value, shared, sharing, granted, format, ...field } of rows) {
        if (value === null || format === "multiple" || sharing === "community-visible") continue;
        if (shared && allowsCommunityMembers(sharing)) fields.push({ ...field, type: "date", format, value, audience: "community-members" });
        else if (granted !== null && allowsSelectedMembers(sharing)) {
          fields.push({ ...field, type: "date", format, value, audience: "selected-members" });
        }
      }
      const published = new Set(tx.select({ fieldId: profileDateEntry.fieldId }).from(profileDateEntry).where(and(
        eq(profileDateEntry.communityId, communityId), eq(profileDateEntry.membershipId, membershipId), eq(profileDateEntry.shared, true),
      )).all().map(({ fieldId }) => fieldId));
      const choices = readChoices(tx, communityId, membershipId);
      for (const field of definitions) {
        if (field.type !== "choice" || field.archived || !published.has(field.id)) continue;
        const picked = choices.get(field.id) ?? new Set<string>();
        const labels = field.options.filter(({ id }) => picked.has(id)).map(({ label }) => label);
        const [first, ...rest] = labels;
        if (first !== undefined) {
          fields.push({ id: field.id, name: field.name, type: "choice", choices: [first, ...rest], audience: "community-members" });
        }
      }
      return {
        ...subject, isViewer: viewer.id === membershipId, fields,
        layout: visibleLayout(layout, new Set(fields.map(({ id }) => id))),
      };
    });
  }

  changeEntry(accountId: string, communityId: string, fieldId: string, action: "save" | "clear", body: unknown) {
    this.db.transaction((tx) => {
      const { membership: actor } = this.memberships.require(accountId, communityId);
      const field = tx.select({
        type: profileDateField.type, format: profileDateField.format, archived: profileDateField.archived, sharing: profileDateField.sharing,
      }).from(profileDateField).where(and(
        eq(profileDateField.communityId, communityId), eq(profileDateField.id, fieldId),
      )).get();
      if (!field) throw missingCommunity();
      const input = parseChange(field.type, action, body);
      const settings = tx.select({ revision: profileDateSettings.revision })
        .from(profileDateSettings).where(eq(profileDateSettings.communityId, communityId)).get();
      if (settings?.revision !== input.expectedRevision) throw entryStale();
      const scope = { communityId, membershipId: actor.id, fieldId };
      const whereEntry = and(
        eq(profileDateEntry.communityId, communityId), eq(profileDateEntry.membershipId, actor.id), eq(profileDateEntry.fieldId, fieldId),
      );
      const current = tx.select({ version: profileDateEntry.version }).from(profileDateEntry).where(whereEntry).get();
      if ((current?.version ?? 0) !== input.expectedVersion) throw entryStale();

      let recipientIds: string[] = [];
      let optionIds: string[] = [];
      if (input.kind !== "clear" && field.archived) {
        throw new ConflictException({
          code: "PROFILE_DATE_ENTRY_UNAVAILABLE",
          message: "This field is no longer available to edit.",
        });
      }
      if (input.kind === "date") {
        if (field.format === "multiple" || field.sharing === "community-visible") throw missingCommunity();
        if ((input.shared && !allowsCommunityMembers(field.sharing))
          || (input.recipientIds.length > 0 && !allowsSelectedMembers(field.sharing))) {
          throw new ConflictException({ code: "PROFILE_DATE_SHARING_UNAVAILABLE", message: "This date can only be kept private." });
        }
        if (!isProfileDateValue(field.format, input.value)) {
          throw new BadRequestException({ code: "INVALID_INPUT", fieldErrors: { value: ["Use the format shown for this date."] } });
        }
        recipientIds = [...new Set(input.recipientIds)];
        requireAvailableRecipients(tx, communityId, actor.id, recipientIds);
      } else if (input.kind === "choice") {
        optionIds = [...new Set(input.optionIds)];
        requireFieldOptions(tx, communityId, fieldId, optionIds);
      }
      const values = {
        value: input.kind === "date" ? input.value : null,
        shared: input.kind === "clear" ? false : input.shared,
        version: input.expectedVersion + 1,
      };
      // Clearing keeps a version so an earlier save cannot recreate the entry.
      tx.insert(profileDateEntry).values({ ...scope, ...values }).onConflictDoUpdate({
        target: [profileDateEntry.communityId, profileDateEntry.membershipId, profileDateEntry.fieldId], set: values,
      }).run();
      replaceGrants(tx, scope, recipientIds);
      replaceChoices(tx, scope, optionIds);
    }, { behavior: "immediate" });
  }

  private readSettings(tx: Transaction, communityId: string): ProfileDateSettings {
    const settings = tx.select({ revision: profileDateSettings.revision })
      .from(profileDateSettings).where(eq(profileDateSettings.communityId, communityId)).get();
    const fields = tx.select().from(profileDateField).where(eq(profileDateField.communityId, communityId))
      .orderBy(asc(profileDateField.position), asc(profileDateField.id)).all();
    const sections = tx.select().from(profileDateSection).where(eq(profileDateSection.communityId, communityId))
      .orderBy(asc(profileDateSection.position), asc(profileDateSection.id)).all();
    const fieldsBySection = new Map<string | null, string[]>();
    for (const { id, sectionId, archived } of fields) {
      if (archived) continue;
      const fieldIds = fieldsBySection.get(sectionId) ?? [];
      fieldIds.push(id);
      fieldsBySection.set(sectionId, fieldIds);
    }
    const subsectionsByParent = new Map<string, ProfileDateSettings["layout"]["sections"][number]["subsections"]>();
    for (const { id, parentId, name } of sections) {
      if (!parentId) continue;
      const subsections = subsectionsByParent.get(parentId) ?? [];
      subsections.push({ id, name, fieldIds: fieldsBySection.get(id) ?? [] });
      subsectionsByParent.set(parentId, subsections);
    }
    const options = readOptions(tx, communityId);
    return {
      ...settings ?? { revision: 0 },
      fields: fields.map((row) => toField(row, options.get(row.id) ?? [])),
      layout: {
        fieldIds: fieldsBySection.get(null) ?? [],
        sections: sections.filter(({ parentId }) => parentId === null).map(({ id, name, icon }) => ({
          id, name, icon, fieldIds: fieldsBySection.get(id) ?? [], subsections: subsectionsByParent.get(id) ?? [],
        })),
      },
    };
  }
}
