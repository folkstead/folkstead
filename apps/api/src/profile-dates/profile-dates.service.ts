import { BadRequestException, ConflictException, Inject, Injectable } from "@nestjs/common";
import { and, asc, eq, inArray, isNotNull, ne, notInArray, sql } from "drizzle-orm";
import {
  deleteProfileDateEntrySchema, isProfileDateValue, putProfileDateEntrySchema, updateProfileDateSettingsSchema,
} from "../../../../libs/contracts/src/profile-dates.js";
import type {
  ProfileDateSettings, SelfProfileDates, SharedMemberProfile, UpdateProfileDateSettings,
} from "../../../../libs/contracts/src/profile-dates.js";
import { activeCommunityMember, MembershipGuard, missingCommunity } from "../communities/membership.guard.js";
import { DATABASE } from "../db/database.js";
import type { AppDatabase } from "../db/database.js";
import { membership, profileDateEntry, profileDateField, profileDateSection, profileDateSettings, user } from "../db/schema.js";
import { validation } from "../validation.js";

type Transaction = Parameters<Parameters<AppDatabase["transaction"]>[0]>[0];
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

function entryStale() {
  return new ConflictException({ code: "PROFILE_DATE_ENTRY_STALE", message: "Refresh Profile Dates and review your changes." });
}

function layoutRows(communityId: string, { fields, layout }: UpdateProfileDateSettings) {
  const definitions = new Map(fields.map((field) => [field.id, field]));
  if (definitions.size !== fields.length) throw settingsError("fields", "Use a unique ID for each date.");

  const sections: (typeof profileDateSection.$inferInsert)[] = [];
  const sectionIds = new Set<string>();
  const placements = new Map<string, { sectionId: string | null; position: number }>();
  function placeFields(fieldIds: string[], sectionId: string | null) {
    fieldIds.forEach((id, position) => {
      if (definitions.get(id)?.archived !== false || placements.has(id)) {
        throw settingsError("layout", "Place each active date exactly once.");
      }
      placements.set(id, { sectionId, position });
    });
  }

  function placeSection(section: { id: string; name: string; fieldIds: string[] }, position: number, parentId: string | null) {
    if (sectionIds.has(section.id) || definitions.has(section.id)) {
      throw settingsError("layout", "Use a unique ID for each section.");
    }
    sectionIds.add(section.id);
    const { id, name } = section;
    sections.push({ id, communityId, name, parentId, position });
    placeFields(section.fieldIds, id);
  }

  placeFields(layout.fieldIds, null);
  layout.sections.forEach((section, position) => {
    placeSection(section, position, null);
    section.subsections.forEach((subsection, order) => placeSection(subsection, order, section.id));
  });
  if (fields.some(({ id, archived }) => !archived && !placements.has(id))) {
    throw settingsError("layout", "Place each active date exactly once.");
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
        throw new ConflictException({ code: "PROFILE_DATE_SETTINGS_STALE", message: "Refresh Profile Dates and review your changes." });
      }
      const { definitions, sections, sectionIds, placements } = layoutRows(communityId, input);
      for (const field of current.fields) {
        const proposed = definitions.get(field.id);
        if (!proposed) throw settingsError("fields", "Archive saved dates instead of removing them.");
        if (proposed.format !== field.format) throw settingsError("fields", "A saved date’s format cannot change.");
      }

      const submittedIds = [...definitions.keys(), ...sectionIds];
      const foreignField = tx.select({ id: profileDateField.id }).from(profileDateField)
        .where(and(ne(profileDateField.communityId, communityId), inArray(profileDateField.id, submittedIds))).get();
      const foreignSection = tx.select({ id: profileDateSection.id }).from(profileDateSection)
        .where(and(ne(profileDateSection.communityId, communityId), inArray(profileDateSection.id, submittedIds))).get();
      if (foreignField || foreignSection) throw settingsError("layout", "Use IDs belonging to this community.");

      const revision = current.revision + 1;
      tx.insert(profileDateSettings).values({ communityId, mode: input.mode, revision })
        .onConflictDoUpdate({ target: profileDateSettings.communityId, set: { mode: input.mode, revision } }).run();
      for (const section of sections) {
        const { name, parentId, position } = section;
        tx.insert(profileDateSection).values(section).onConflictDoUpdate({
          target: profileDateSection.id, set: { name, parentId, position },
        }).run();
      }
      for (const field of input.fields) {
        const { name, helpText, archived } = field;
        const { sectionId, position } = placements.get(field.id) ?? { sectionId: null, position: 0 };
        tx.insert(profileDateField).values({ ...field, communityId, sectionId, position }).onConflictDoUpdate({
          target: profileDateField.id, set: { name, helpText, archived, sectionId, position },
        }).run();
      }
      tx.delete(profileDateSection).where(and(
        eq(profileDateSection.communityId, communityId), notInArray(profileDateSection.id, sectionIds),
      )).run();

      const archivedIds = input.fields.filter((field) => field.archived).map((field) => field.id);
      tx.update(profileDateEntry).set({ shared: false, version: sql`${profileDateEntry.version} + 1` })
        .where(and(
          eq(profileDateEntry.communityId, communityId), eq(profileDateEntry.shared, true),
          input.mode === "member-controlled" ? inArray(profileDateEntry.fieldId, archivedIds) : undefined,
        )).run();
      return this.readSettings(tx, communityId);
    }, { behavior: "immediate" });
  }

  self(accountId: string, communityId: string): SelfProfileDates {
    return this.db.transaction((tx) => {
      const { membership: actor } = this.memberships.require(accountId, communityId);
      const { mode, revision, fields, layout } = this.readSettings(tx, communityId);
      const entries = tx.select().from(profileDateEntry).where(and(
        eq(profileDateEntry.communityId, communityId), eq(profileDateEntry.membershipId, actor.id),
      )).all();
      const byField = new Map(entries.map((entry) => [entry.fieldId, entry]));
      const activeFields: SelfProfileDates["fields"] = [];
      const inactiveEntries: SelfProfileDates["inactiveEntries"] = [];
      for (const { archived, ...field } of fields) {
        const entry = byField.get(field.id);
        if (mode !== "off" && !archived) {
          activeFields.push({
            ...field, value: entry?.value ?? null, shared: mode === "member-controlled" && (entry?.shared ?? false),
            version: entry?.version ?? 0,
          });
        } else if (entry && entry.value !== null) {
          inactiveEntries.push({ ...field, value: entry.value, version: entry.version });
        }
      }
      return {
        mode, revision, membershipId: actor.id, displayName: actor.displayName,
        fields: activeFields, layout: mode === "off" ? emptyLayout : layout, inactiveEntries,
      };
    });
  }

  shared(accountId: string, communityId: string, membershipId: string): SharedMemberProfile {
    return this.db.transaction((tx) => {
      this.memberships.require(accountId, communityId);
      const subject = tx.select({ displayName: membership.displayName }).from(membership)
        .innerJoin(user, eq(user.id, membership.accountId)).where(and(
          eq(membership.communityId, communityId), eq(membership.id, membershipId), activeCommunityMember(),
        )).get();
      if (!subject) throw missingCommunity();
      const { mode, layout } = this.readSettings(tx, communityId);
      if (mode !== "member-controlled") return { ...subject, fields: [], layout: emptyLayout };
      const rows = tx.select({
        id: profileDateField.id, name: profileDateField.name, format: profileDateField.format, value: profileDateEntry.value,
      }).from(profileDateEntry).innerJoin(profileDateField, and(
        eq(profileDateField.communityId, profileDateEntry.communityId), eq(profileDateField.id, profileDateEntry.fieldId),
      )).where(and(
        eq(profileDateEntry.communityId, communityId), eq(profileDateEntry.membershipId, membershipId),
        eq(profileDateEntry.shared, true), eq(profileDateField.archived, false), isNotNull(profileDateEntry.value),
      )).all();
      const fields = rows.flatMap(({ value, ...field }) => value === null ? [] : [{ ...field, value }]);
      return { ...subject, fields, layout: visibleLayout(layout, new Set(fields.map(({ id }) => id))) };
    });
  }

  changeEntry(accountId: string, communityId: string, fieldId: string, action: "save" | "clear", body: unknown) {
    this.db.transaction((tx) => {
      const { membership: actor } = this.memberships.require(accountId, communityId);
      const field = tx.select({ format: profileDateField.format, archived: profileDateField.archived })
        .from(profileDateField).where(and(
          eq(profileDateField.communityId, communityId), eq(profileDateField.id, fieldId),
        )).get();
      if (!field) throw missingCommunity();
      const input = action === "save"
        ? validation(putProfileDateEntrySchema, body)
        : { ...validation(deleteProfileDateEntrySchema, body), value: null, shared: false };
      const settings = tx.select({ mode: profileDateSettings.mode, revision: profileDateSettings.revision })
        .from(profileDateSettings).where(eq(profileDateSettings.communityId, communityId)).get();
      if (settings?.revision !== input.expectedRevision) throw entryStale();
      const scope = { communityId, membershipId: actor.id, fieldId };
      const whereEntry = and(
        eq(profileDateEntry.communityId, communityId), eq(profileDateEntry.membershipId, actor.id), eq(profileDateEntry.fieldId, fieldId),
      );
      const current = tx.select({ version: profileDateEntry.version }).from(profileDateEntry).where(whereEntry).get();
      if ((current?.version ?? 0) !== input.expectedVersion) throw entryStale();

      if (input.value !== null) {
        if (settings.mode === "off" || field.archived) {
          throw new ConflictException({ code: "PROFILE_DATE_ENTRY_UNAVAILABLE", message: "This date is no longer available to edit." });
        }
        if (input.shared && settings.mode !== "member-controlled") {
          throw new ConflictException({ code: "PROFILE_DATE_SHARING_UNAVAILABLE", message: "Profile Dates are private in this community." });
        }
        if (!isProfileDateValue(field.format, input.value)) {
          throw new BadRequestException({ code: "INVALID_INPUT", fieldErrors: { value: ["Use the format shown for this date."] } });
        }
      }
      const values = {
        value: input.value,
        shared: input.shared,
        version: input.expectedVersion + 1,
      };
      // Clearing keeps a version so an earlier save cannot recreate the entry.
      tx.insert(profileDateEntry).values({ ...scope, ...values }).onConflictDoUpdate({
        target: [profileDateEntry.communityId, profileDateEntry.membershipId, profileDateEntry.fieldId], set: values,
      }).run();
    }, { behavior: "immediate" });
  }

  private readSettings(tx: Transaction, communityId: string): ProfileDateSettings {
    const settings = tx.select({ mode: profileDateSettings.mode, revision: profileDateSettings.revision })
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
    return {
      ...settings ?? { mode: "off", revision: 0 },
      fields: fields.map(({ id, name, helpText, format, archived }) => ({ id, name, helpText, format, archived })),
      layout: {
        fieldIds: fieldsBySection.get(null) ?? [],
        sections: sections.filter(({ parentId }) => parentId === null).map(({ id, name }) => ({
          id, name, fieldIds: fieldsBySection.get(id) ?? [], subsections: subsectionsByParent.get(id) ?? [],
        })),
      },
    };
  }
}
