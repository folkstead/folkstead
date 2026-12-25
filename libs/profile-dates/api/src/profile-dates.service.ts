import { BadRequestException, ConflictException, Inject, Injectable } from "@nestjs/common";
import { and, asc, eq, inArray, isNotNull, ne, notInArray, sql } from "drizzle-orm";
import {
  allowsCommunityMembers, allowsSelectedMembers, deleteProfileDateEntrySchema, isProfileDateValue, profileLinkSchema, profileTextValueSchema,
  putProfileChoiceEntrySchema, putProfileDateEntrySchema, putProfileEmailEntrySchema, putProfileLinkEntrySchema, putProfilePhoneEntrySchema,
  putProfileTextEntrySchema, dismissRequiredProfileSchema, putCelebrationConsentSchema, updateCelebrationSettingsSchema,
  updateProfileDateSettingsSchema,
} from "#profile-dates/contracts";
import type {
  CelebrationConsent, CelebrationSettings, ProfileChoiceSelection, ProfileDateFormat, ProfileDateSettings, ProfileDateSharing, ProfileField, ProfileSectionIcon, RequiredProfile, RequiredProfileCounts, SelfProfileDates, SharedMemberProfile, UpdateProfileDateSettings,
} from "#profile-dates/contracts";
import { updateMemberSharingSchema } from "#contracts/community";
import type { Database, MemberBlocks } from "#platform/api";
import {
  profileCelebrationConsent, profileDateEntry, profileDateField, profileDateGrant, profileDateSection, profileDateSettings, profileFieldOption,
  profileRequiredDismissal,
} from "./schema.js";
import {
  deleteFieldConsents, eligibleCelebrationFields, hasCelebrationConsent, ProfileCelebrationChanges, readCelebrationValues, writeCelebrationValues,
} from "./profile-celebrations.js";
import { clearFieldGrants, replaceGrants, requireAvailableRecipients } from "./profile-date-grants.js";
import type { Transaction } from "./profile-date-grants.js";
import { readChoices, readOptions, replaceChoices, requireFieldOptions, saveOptions } from "./profile-field-choices.js";
import type { ChoiceOption } from "./profile-field-choices.js";
import { completions, readRequired, requiredFields } from "./profile-required.js";
import { activeCommunityMember, featureEnabled, MEMBER_BLOCKS, MemberBadges, MembershipGuard, missingCommunity, DATABASE, photoVersion, requireFeature, validation } from "#platform/api";
import { memberPhoto, membership, user } from "#platform/api/schema";

const nameCollator = new Intl.Collator(undefined, { sensitivity: "base" });
type Layout = ProfileDateSettings["layout"];
const emptyLayout: Layout = { sections: [] };

function settingsError(field: "fields" | "layout", message: string) {
  return new BadRequestException({ code: "INVALID_INPUT", fieldErrors: { [field]: [message] } });
}

function visibleLayout(layout: Layout, fieldIds: Set<string>): Layout {
  const visibleFields = (ids: string[]) => ids.filter((id) => fieldIds.has(id));
  return {
    sections: layout.sections.map((section) => ({
      ...section,
      fieldIds: visibleFields(section.fieldIds),
      subsections: section.subsections.map((subsection) => ({
        ...subsection, fieldIds: visibleFields(subsection.fieldIds),
      })).filter((subsection) => subsection.fieldIds.length > 0),
    })).filter((section) => section.fieldIds.length > 0 || section.subsections.length > 0),
  };
}

function photoVersionOf(db: Pick<Database, "select">, membershipId: string) {
  const photo = db.select({ storageKey: memberPhoto.storageKey }).from(memberPhoto).where(eq(memberPhoto.membershipId, membershipId)).get();
  return photo ? photoVersion(photo.storageKey) : null;
}

function unreachable(value: never): never {
  throw new Error("Unexpected profile field " + JSON.stringify(value));
}

type StoredFormat = typeof profileDateField.$inferSelect["format"];

/** Narrows a stored row to the contract union; a row that breaks the type rules is corrupt data. */
function toField(
  row: typeof profileDateField.$inferSelect, options: ChoiceOption[],
): ProfileField {
  const { id, name, helpText, archived, sharing, format, required } = row;
  switch (row.type) {
    case "choice":
      if (sharing !== "community-visible") throw new Error("A choice field must be Community Visible.");
      if (format !== "single" && format !== "multiple") throw new Error("A choice field must be single or multiple.");
      return { id, type: "choice", name, helpText, archived, required, sharing, selection: format, options };
    case "text":
      if (sharing !== "community-visible") throw new Error("A text field must be Community Visible.");
      if (format !== "short" && format !== "multiline") throw new Error("A text field must be short or multiline.");
      return { id, type: "text", name, helpText, archived, required, sharing, format };
    case "link":
      if (sharing !== "community-visible") throw new Error("A link field must be Community Visible.");
      if (format !== "https") throw new Error("A link field must be https.");
      return { id, type: "link", name, helpText, archived, required, sharing };
    case "date":
      if (sharing === "community-visible") throw new Error("A date field cannot be Community Visible.");
      if (format !== "month-day" && format !== "full-date") throw new Error("A date field must be a month and day or a full date.");
      return { id, type: "date", name, helpText, archived, required, sharing, format };
    case "phone":
    case "email":
      if (sharing === "community-visible") throw new Error("A " + row.type + " field cannot be Community Visible.");
      if (format !== "none") throw new Error("A " + row.type + " field has no format.");
      return { id, type: row.type, name, helpText, archived, required, sharing };
    default:
      return unreachable(row.type);
  }
}

/** The setting each type fixes at creation, as stored in the format column. */
function storedFormat(field: ProfileField): StoredFormat {
  switch (field.type) {
    case "date": return field.format;
    case "choice": return field.selection;
    case "text": return field.format;
    case "link": return "https";
    case "phone":
    case "email": return "none";
    default: return unreachable(field);
  }
}

function fixedSettingMessage(field: ProfileField) {
  switch (field.type) {
    case "date": return "A saved date’s format cannot change.";
    case "choice": return "A saved choice field’s selection cannot change.";
    case "text": return "A saved text field’s length cannot change.";
    case "link": return "A saved link field’s setting cannot change.";
    case "phone": return "A saved phone field’s setting cannot change.";
    case "email": return "A saved email field’s setting cannot change.";
    default: return unreachable(field);
  }
}

function invalidInput(field: "value" | "optionIds", message: string) {
  return new BadRequestException({ code: "INVALID_INPUT", fieldErrors: { [field]: [message] } });
}

type Change = { expectedRevision: number; expectedVersion: number } & (
  | { kind: "clear" }
  | { kind: "date"; format: ProfileDateFormat; sharing: ProfileDateSharing; value: string; shared: boolean; recipientIds: string[] }
  | { kind: "contact"; type: "phone" | "email"; sharing: ProfileDateSharing; value: string; shared: boolean; recipientIds: string[] }
  | { kind: "choice"; selection: ProfileChoiceSelection; optionIds: string[]; shared: boolean }
  | { kind: "value"; value: string; shared: boolean }
);

/** The stored field picks the schema, so each type rejects the other types' keys. */
function parseChange(field: ProfileField, action: "save" | "clear", body: unknown): Change {
  if (action === "clear") {
    const { expectedRevision, expectedVersion } = validation(deleteProfileDateEntrySchema, body);
    return { kind: "clear", expectedRevision, expectedVersion };
  }
  switch (field.type) {
    case "choice": {
      const { expectedRevision, expectedVersion, optionIds, shared } = validation(putProfileChoiceEntrySchema, body);
      return { kind: "choice", expectedRevision, expectedVersion, selection: field.selection, optionIds, shared };
    }
    case "text": {
      const { expectedRevision, expectedVersion, value, shared } = validation(putProfileTextEntrySchema, body);
      const text = profileTextValueSchema(field.format).safeParse(value);
      if (!text.success) throw invalidInput("value", text.error.issues[0]?.message ?? "Enter some text.");
      return { kind: "value", expectedRevision, expectedVersion, value: text.data, shared };
    }
    case "link": {
      const { expectedRevision, expectedVersion, value, shared } = validation(putProfileLinkEntrySchema, body);
      const link = profileLinkSchema.safeParse(value);
      if (!link.success) throw invalidInput("value", link.error.issues[0]?.message ?? "Enter a valid link.");
      return { kind: "value", expectedRevision, expectedVersion, value: link.data, shared };
    }
    case "date": {
      const { expectedRevision, expectedVersion, value, shared, recipientIds } = validation(putProfileDateEntrySchema, body);
      return { kind: "date", expectedRevision, expectedVersion, format: field.format, sharing: field.sharing, value, shared, recipientIds };
    }
    case "phone": {
      // Parsing yields the E.164 number to store.
      const { expectedRevision, expectedVersion, value, shared, recipientIds } = validation(putProfilePhoneEntrySchema, body);
      return { kind: "contact", expectedRevision, expectedVersion, type: "phone", sharing: field.sharing, value, shared, recipientIds };
    }
    case "email": {
      const { expectedRevision, expectedVersion, value, shared, recipientIds } = validation(putProfileEmailEntrySchema, body);
      return { kind: "contact", expectedRevision, expectedVersion, type: "email", sharing: field.sharing, value, shared, recipientIds };
    }
    default:
      return unreachable(field);
  }
}

function entryStale() {
  return new ConflictException({ code: "PROFILE_DATE_ENTRY_STALE", message: "Refresh your profile fields and review your changes." });
}

function layoutRows(communityId: string, { fields, layout }: UpdateProfileDateSettings) {
  const definitions = new Map(fields.map((field) => [field.id, field]));
  if (definitions.size !== fields.length) throw settingsError("fields", "Use a unique ID for each field.");

  const sections: (typeof profileDateSection.$inferInsert)[] = [];
  const sectionIds = new Set<string>();
  const placements = new Map<string, { sectionId: string; position: number }>();
  function placeFields(fieldIds: string[], sectionId: string) {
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
    @Inject(DATABASE) private readonly db: Database,
    @Inject(MembershipGuard) private readonly memberships: MembershipGuard,
    @Inject(ProfileCelebrationChanges) private readonly celebrationChanges: ProfileCelebrationChanges,
    @Inject(MEMBER_BLOCKS) private readonly blocks: MemberBlocks,
    @Inject(MemberBadges) private readonly memberBadges: MemberBadges,
  ) {}

  settings(accountId: string, communityId: string): ProfileDateSettings {
    return this.db.transaction((tx) => {
      this.memberships.require(accountId, communityId, "profileFields");
      return this.readSettings(tx, communityId);
    });
  }

  updateSettings(accountId: string, communityId: string, body: unknown): ProfileDateSettings {
    const saved = this.db.transaction((tx) => {
      this.memberships.require(accountId, communityId, "profileFields");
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
        if (storedFormat(proposed) !== storedFormat(field)) throw settingsError("fields", fixedSettingMessage(field));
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
        const { id, type, name, helpText, archived, required, sharing } = field;
        const format = storedFormat(field);
        const saved = current.fields.find((other) => other.id === id);
        // A field the owner relabels or re-explains may now ask for something else, so no copy may land in it again.
        const retired = saved && (saved.name !== name || saved.helpText !== helpText) ? { defaultKey: null } : {};
        const { sectionId, position } = placements.get(field.id) ?? { sectionId: null, position: 0 };
        tx.insert(profileDateField).values({ id, type, format, name, helpText, archived, required, sharing, communityId, sectionId, position })
          .onConflictDoUpdate({
            target: profileDateField.id, set: { name, helpText, archived, required, sharing, sectionId, position, ...retired },
          }).run();
        if (field.type === "choice") saveOptions(tx, communityId, field.id, field.options);
      }
      tx.delete(profileDateSection).where(and(
        eq(profileDateSection.communityId, communityId), notInArray(profileDateSection.id, sectionIds),
      )).run();

      // A field that stops being required is no longer a dismissed gap; requiring it again brings the card back.
      tx.delete(profileRequiredDismissal).where(and(
        eq(profileRequiredDismissal.communityId, communityId),
        inArray(profileRequiredDismissal.fieldId, input.fields.filter((field) => field.archived || !field.required).map(({ id }) => id)),
      )).run();
      const noCommunity = input.fields.filter((field) => field.archived || !allowsCommunityMembers(field.sharing)).map((field) => field.id);
      tx.update(profileDateEntry).set({ shared: false, version: sql`${profileDateEntry.version} + 1` })
        .where(and(
          eq(profileDateEntry.communityId, communityId), eq(profileDateEntry.shared, true),
          inArray(profileDateEntry.fieldId, noCommunity),
        )).run();
      clearFieldGrants(tx, communityId, input.fields
        .filter((field) => field.archived || !allowsSelectedMembers(field.sharing)).map((field) => field.id));
      // An archived field cannot be celebrated: the choice and its consents go, and nothing is celebrated until the owner chooses
      // again. The Celebrations switch stays as the owner left it.
      const celebrated = readCelebrationValues(tx, communityId).fieldId;
      if (celebrated !== null && definitions.get(celebrated)?.archived !== false) {
        deleteFieldConsents(tx, communityId, celebrated);
        writeCelebrationValues(tx, communityId, { fieldId: null });
      }
      return this.readSettings(tx, communityId);
    }, { behavior: "immediate" });
    this.celebrationChanges.notify();
    return saved;
  }

  celebrationSettings(accountId: string, communityId: string): CelebrationSettings {
    return this.db.transaction((tx) => {
      this.memberships.require(accountId, communityId, "settings");
      return this.readCelebrationSettings(tx, communityId);
    });
  }

  updateCelebrationSettings(accountId: string, communityId: string, body: unknown): CelebrationSettings {
    const { saved, changed } = this.db.transaction((tx) => {
      this.memberships.require(accountId, communityId, "settings");
      const input = validation(updateCelebrationSettingsSchema, body);
      const current = readCelebrationValues(tx, communityId);
      if (current.fieldId === input.fieldId) {
        return { saved: this.readCelebrationSettings(tx, communityId), changed: false };
      }
      if (current.fieldId !== input.expected.fieldId) {
        throw new ConflictException({ code: "COMMUNITY_SETTINGS_CONFLICT" });
      }
      if (input.fieldId !== null && !eligibleCelebrationFields(this.readSettings(tx, communityId)).some(({ id }) => id === input.fieldId)) {
        throw new BadRequestException({ code: "INVALID_INPUT", fieldErrors: { fieldId: ["Choose an active date with a year."] } });
      }
      // Consents belong to one field: choosing another, or none, removes them, so choosing the old one again celebrates nobody.
      if (current.fieldId !== null && current.fieldId !== input.fieldId) deleteFieldConsents(tx, communityId, current.fieldId);
      writeCelebrationValues(tx, communityId, { fieldId: input.fieldId });
      return { saved: this.readCelebrationSettings(tx, communityId), changed: true };
    }, { behavior: "immediate" });
    if (changed) this.celebrationChanges.notify();
    return saved;
  }

  /**
   * The session's own consent. Withdrawing is always accepted; consenting needs the field to be the celebrated one. Both answer as a
   * missing community while Celebrations is off, and every consent is kept.
   */
  saveCelebrationConsent(accountId: string, communityId: string, fieldId: string, body: unknown): CelebrationConsent {
    const saved = this.db.transaction((tx) => {
      const { membership: actor, community: current } = this.memberships.require(accountId, communityId);
      requireFeature(current, "celebrations");
      const { consent } = validation(putCelebrationConsentSchema, body);
      const where = and(
        eq(profileCelebrationConsent.communityId, communityId), eq(profileCelebrationConsent.membershipId, actor.id),
        eq(profileCelebrationConsent.fieldId, fieldId),
      );
      if (!consent) {
        tx.delete(profileCelebrationConsent).where(where).run();
        return { consent };
      }
      const known = tx.select({ id: profileDateField.id }).from(profileDateField).where(and(
        eq(profileDateField.communityId, communityId), eq(profileDateField.id, fieldId),
      )).get();
      if (!known) throw missingCommunity();
      if (readCelebrationValues(tx, communityId).fieldId !== fieldId) {
        throw new ConflictException({ code: "PROFILE_CELEBRATION_UNAVAILABLE", message: "This date is not celebrated in this community." });
      }
      tx.insert(profileCelebrationConsent).values({ communityId, membershipId: actor.id, fieldId, consentedAt: new Date() })
        .onConflictDoNothing().run();
      return { consent };
    }, { behavior: "immediate" });
    this.celebrationChanges.notify();
    return saved;
  }

  self(accountId: string, communityId: string): SelfProfileDates {
    return this.db.transaction((tx) => {
      const { membership: actor, community: viewerCommunity } = this.memberships.require(accountId, communityId);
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
        const version = entry?.version ?? 0;
        switch (field.type) {
          case "choice": {
            const picked = choices.get(field.id) ?? new Set<string>();
            const selected = field.options.filter(({ id }) => picked.has(id));
            const { archived, options, ...rest } = field;
            if (!archived) {
              activeFields.push({
                ...rest, options, selectedOptionIds: selected.map(({ id }) => id),
                shared: (entry?.shared ?? false) && selected.length > 0, version,
              });
            } else if (entry && selected.length > 0) {
              inactiveEntries.push({
                id: field.id, name: field.name, helpText: field.helpText, type: "choice",
                choices: selected.map(({ label }) => label), version: entry.version,
              });
            }
            break;
          }
          case "text": {
            const { archived, ...rest } = field;
            const value = entry?.value ?? null;
            if (!archived) activeFields.push({ ...rest, value, shared: (entry?.shared ?? false) && value !== null, version });
            else if (entry && value !== null) {
              inactiveEntries.push({ id: field.id, name: field.name, helpText: field.helpText, type: "text", format: field.format, value, version });
            }
            break;
          }
          case "link": {
            const { archived, ...rest } = field;
            const value = entry?.value ?? null;
            if (!archived) activeFields.push({ ...rest, value, shared: (entry?.shared ?? false) && value !== null, version });
            else if (entry && value !== null) {
              inactiveEntries.push({ id: field.id, name: field.name, helpText: field.helpText, type: "link", value, version });
            }
            break;
          }
          case "date":
          case "phone":
          case "email": {
            const { archived, required, sharing, ...rest } = field;
            if (!archived) {
              activeFields.push({
                ...rest, required, sharing, value: entry?.value ?? null,
                shared: allowsCommunityMembers(sharing) && (entry?.shared ?? false), version,
                recipients: allowsSelectedMembers(sharing)
                  ? recipients.filter((recipient) => recipient.fieldId === field.id)
                    .map(({ membershipId, displayName }) => ({ membershipId, displayName }))
                  : [],
              });
            } else if (entry && entry.value !== null) {
              inactiveEntries.push({ ...rest, value: entry.value, version: entry.version });
            }
            break;
          }
          default:
            unreachable(field);
        }
      }
      const celebrated = featureEnabled(viewerCommunity, "celebrations") ? readCelebrationValues(tx, communityId) : { fieldId: null };
      return {
        revision, membershipId: actor.id, displayName: actor.displayName, photoVersion: photoVersionOf(tx, actor.id),
        fields: activeFields, layout: activeFields.length ? layout : emptyLayout, inactiveEntries,
        // Only while Celebrations is on, so Edit Profile offers consent only then.
        celebration: celebrated.fieldId === null ? null : {
          fieldId: celebrated.fieldId, consent: hasCelebrationConsent(tx, communityId, actor.id, celebrated.fieldId),
        },
      };
    });
  }

  required(accountId: string, communityId: string): RequiredProfile {
    return this.db.transaction((tx) => {
      const { membership: actor } = this.memberships.require(accountId, communityId);
      return readRequired(tx, communityId, actor.id, this.readSettings(tx, communityId));
    });
  }

  dismissRequired(accountId: string, communityId: string, body: unknown) {
    this.db.transaction((tx) => {
      const { membership: actor } = this.memberships.require(accountId, communityId);
      const { fieldIds } = validation(dismissRequiredProfileSchema, body);
      const asked = new Set(fieldIds);
      const { missing } = readRequired(tx, communityId, actor.id, this.readSettings(tx, communityId));
      tx.delete(profileRequiredDismissal).where(and(
        eq(profileRequiredDismissal.communityId, communityId), eq(profileRequiredDismissal.membershipId, actor.id),
      )).run();
      for (const { id } of missing) {
        if (asked.has(id)) tx.insert(profileRequiredDismissal).values({ communityId, membershipId: actor.id, fieldId: id }).run();
      }
    }, { behavior: "immediate" });
  }

  requiredCounts(accountId: string, communityId: string): RequiredProfileCounts {
    return this.db.transaction((tx) => {
      this.memberships.require(accountId, communityId, "profileFields");
      const required = requiredFields(this.readSettings(tx, communityId));
      const done = completions(tx, communityId, required.map(({ id }) => id));
      const active = new Set(tx.select({ id: membership.id }).from(membership).innerJoin(user, eq(user.id, membership.accountId))
        .where(and(eq(membership.communityId, communityId), activeCommunityMember())).all().map(({ id }) => id));
      return {
        fields: required.map(({ id }) => ({
          fieldId: id, missing: [...active].filter((membershipId) => !done.get(id)?.has(membershipId)).length,
        })),
      };
    });
  }

  memberSinceSharing(accountId: string, communityId: string) {
    return { shown: this.memberships.require(accountId, communityId).membership.showMemberSince };
  }

  updateMemberSinceSharing(accountId: string, communityId: string, body: unknown) {
    return this.db.transaction((tx) => {
      const { membership: actor } = this.memberships.require(accountId, communityId);
      const { shown, expectedShown } = validation(updateMemberSharingSchema, body);
      if (actor.showMemberSince !== expectedShown) throw new ConflictException({ code: "MEMBER_SINCE_STALE" });
      tx.update(membership).set({ showMemberSince: shown })
        .where(and(eq(membership.communityId, communityId), eq(membership.id, actor.id))).run();
      return { shown };
    }, { behavior: "immediate" });
  }

  shared(accountId: string, communityId: string, membershipId: string): SharedMemberProfile {
    return this.readShared(accountId, communityId, membershipId).profile;
  }

  ownProfileView(accountId: string, communityId: string) {
    return this.readShared(accountId, communityId);
  }

  private readShared(accountId: string, communityId: string, subjectId?: string): { membershipId: string; profile: SharedMemberProfile } {
    return this.db.transaction((tx) => {
      const { community: viewerCommunity, membership: viewer } = this.memberships.require(accountId, communityId);
      const membershipId = subjectId ?? viewer.id;
      const subject = tx.select({
        displayName: membership.displayName, role: membership.role, storageKey: memberPhoto.storageKey,
        createdAt: membership.createdAt, showMemberSince: membership.showMemberSince,
      }).from(membership)
        .leftJoin(memberPhoto, eq(memberPhoto.membershipId, membership.id))
        .innerJoin(user, eq(user.id, membership.accountId)).where(and(
          eq(membership.communityId, communityId), eq(membership.id, membershipId), activeCommunityMember(),
        )).get();
      if (!subject) throw missingCommunity();
      const isViewer = viewer.id === membershipId;
      const blockedPair = !isViewer && this.blocks.blockedWith(tx, communityId, viewer.id).has(membershipId);
      const blockedByMe = !isViewer && (this.blocks.blockedBy?.(tx, communityId, viewer.id, membershipId) ?? false);
      const { layout, fields: definitions } = this.readSettings(tx, communityId);
      const rows = tx.select({
        id: profileDateField.id, name: profileDateField.name, type: profileDateField.type, format: profileDateField.format, value: profileDateEntry.value,
        shared: profileDateEntry.shared, sharing: profileDateField.sharing, granted: profileDateGrant.recipientId,
      }).from(profileDateEntry).innerJoin(profileDateField, and(
        eq(profileDateField.communityId, profileDateEntry.communityId), eq(profileDateField.id, profileDateEntry.fieldId),
      )).leftJoin(profileDateGrant, and(
        eq(profileDateGrant.communityId, profileDateEntry.communityId), eq(profileDateGrant.membershipId, profileDateEntry.membershipId),
        eq(profileDateGrant.fieldId, profileDateEntry.fieldId), eq(profileDateGrant.recipientId, viewer.id),
      )).where(and(
        eq(profileDateEntry.communityId, communityId), eq(profileDateEntry.membershipId, membershipId),
        eq(profileDateField.archived, false), inArray(profileDateField.type, ["date", "phone", "email"]), isNotNull(profileDateEntry.value),
      )).all();
      const fields: SharedMemberProfile["fields"] = [];
      for (const { value, shared, sharing, granted, format, type, ...field } of rows) {
        if (value === null || sharing === "community-visible") continue;
        // Phone and email are hidden both ways while blocked, even when shared with Community Members; Selected Members grants are also hidden.
        if (blockedPair && (type === "phone" || type === "email")) continue;
        const audience = shared && allowsCommunityMembers(sharing) ? "community-members"
          : !blockedPair && granted !== null && allowsSelectedMembers(sharing) ? "selected-members" : null;
        if (audience === null) continue;
        if (type === "phone" || type === "email") fields.push({ ...field, type, value, audience });
        else if (type === "date" && (format === "month-day" || format === "full-date")) fields.push({ ...field, type, format, value, audience });
      }
      const published = new Map(tx.select({ fieldId: profileDateEntry.fieldId, value: profileDateEntry.value }).from(profileDateEntry).where(and(
        eq(profileDateEntry.communityId, communityId), eq(profileDateEntry.membershipId, membershipId), eq(profileDateEntry.shared, true),
      )).all().map(({ fieldId, value }) => [fieldId, value]));
      const choices = readChoices(tx, communityId, membershipId);
      for (const field of definitions) {
        if (field.archived || !published.has(field.id)) continue;
        const value = published.get(field.id) ?? null;
        switch (field.type) {
          case "choice": {
            const picked = choices.get(field.id) ?? new Set<string>();
            const labels = field.options.filter(({ id }) => picked.has(id)).map(({ label }) => label);
            const [first, ...rest] = labels;
            if (first !== undefined) {
              fields.push({ id: field.id, name: field.name, type: "choice", choices: [first, ...rest], audience: "community-members" });
            }
            break;
          }
          case "text":
            if (value !== null) fields.push({ id: field.id, name: field.name, type: "text", format: field.format, value, audience: "community-members" });
            break;
          case "link":
            if (value !== null) fields.push({ id: field.id, name: field.name, type: "link", value, audience: "community-members" });
            break;
          case "date":
          case "phone":
          case "email":
            // Dates, phones, and emails are read above, with their own audiences.
            break;
          default:
            unreachable(field);
        }
      }
      const profile: SharedMemberProfile = {
        displayName: subject.displayName, photoVersion: subject.storageKey === null ? null : photoVersion(subject.storageKey), owner: subject.role === "owner", ...(subject.role === "admin" ? { admin: true } : {}), isViewer, ...(blockedByMe ? { blockedByMe: true as const } : {}), fields,
        ...(subject.showMemberSince ? { memberSince: new Intl.DateTimeFormat("en-CA", {
          timeZone: viewerCommunity.timeZone, month: "2-digit", year: "numeric",
        }).format(subject.createdAt) } : {}),
        badges: this.memberBadges.for(tx, viewerCommunity, { viewerId: viewer.id, subjectIds: [membershipId], now: new Date() }).get(membershipId) ?? [],
        layout: visibleLayout(layout, new Set(fields.map(({ id }) => id))),
      };
      return { membershipId, profile };
    });
  }

  changeEntry(accountId: string, communityId: string, fieldId: string, action: "save" | "clear", body: unknown) {
    this.saveEntryChange(accountId, communityId, fieldId, action, body);
    // A new or cleared date can make a celebration due, or take it away.
    this.celebrationChanges.notify();
  }

  private saveEntryChange(accountId: string, communityId: string, fieldId: string, action: "save" | "clear", body: unknown) {
    this.db.transaction((tx) => {
      const { membership: actor } = this.memberships.require(accountId, communityId);
      const row = tx.select().from(profileDateField).where(and(
        eq(profileDateField.communityId, communityId), eq(profileDateField.id, fieldId),
      )).get();
      if (!row) throw missingCommunity();
      // Options are checked against the database below, so the narrowed field needs none.
      const field = toField(row, []);
      const input = parseChange(field, action, body);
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
      switch (input.kind) {
        case "clear":
          break;
        case "date":
        case "contact":
          if ((input.shared && !allowsCommunityMembers(input.sharing))
            || (input.recipientIds.length > 0 && !allowsSelectedMembers(input.sharing))) {
            const noun = input.kind === "date" ? "date" : input.type === "phone" ? "number" : "email address";
            throw new ConflictException({ code: "PROFILE_DATE_SHARING_UNAVAILABLE", message: "This " + noun + " can only be kept private." });
          }
          if (input.kind === "date" && !isProfileDateValue(input.format, input.value)) {
            throw invalidInput("value", "Use the format shown for this date.");
          }
          recipientIds = [...new Set(input.recipientIds)];
          requireAvailableRecipients(tx, communityId, actor.id, recipientIds, this.blocks.blockedWith(tx, communityId, actor.id));
          break;
        case "choice":
          optionIds = [...new Set(input.optionIds)];
          if (input.selection === "single" && optionIds.length !== 1) throw invalidInput("optionIds", "Choose one option.");
          requireFieldOptions(tx, communityId, fieldId, optionIds);
          break;
        case "value":
          break;
        default:
          unreachable(input);
      }
      const values = {
        value: input.kind === "clear" || input.kind === "choice" ? null : input.value,
        shared: input.kind === "clear" ? false : input.shared,
        version: input.expectedVersion + 1,
      };
      // Clearing keeps a version so an earlier save cannot recreate the entry.
      tx.insert(profileDateEntry).values({ ...scope, ...values }).onConflictDoUpdate({
        target: [profileDateEntry.communityId, profileDateEntry.membershipId, profileDateEntry.fieldId], set: values,
      }).run();
      // A completed field is no longer a dismissed gap; clearing it later is a fresh gap.
      if (input.kind !== "clear") {
        tx.delete(profileRequiredDismissal).where(and(
          eq(profileRequiredDismissal.communityId, communityId), eq(profileRequiredDismissal.membershipId, actor.id),
          eq(profileRequiredDismissal.fieldId, fieldId),
        )).run();
      }
      replaceGrants(tx, scope, recipientIds);
      replaceChoices(tx, scope, optionIds);
    }, { behavior: "immediate" });
  }

  private readCelebrationSettings(tx: Transaction, communityId: string): CelebrationSettings {
    return { ...readCelebrationValues(tx, communityId), fields: eligibleCelebrationFields(this.readSettings(tx, communityId)) };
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
        sections: sections.filter(({ parentId }) => parentId === null).map(({ id, name, icon }) => ({
          id, name, icon, fieldIds: fieldsBySection.get(id) ?? [], subsections: subsectionsByParent.get(id) ?? [],
        })),
      },
    };
  }
}
