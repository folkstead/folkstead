import { and, eq, inArray, isNotNull } from "drizzle-orm";
import type { ProfileDateSettings } from "#profile-dates/contracts";
import { profileDateEntry, profileDateField, profileFieldChoice, profileRequiredDismissal } from "./schema.js";
import type { Transaction } from "./profile-date-grants.js";

/** Active required fields in layout order: a section's own fields, then its subsections'. */
export function requiredFields({ fields, layout }: ProfileDateSettings) {
  const byId = new Map(fields.map((field) => [field.id, field]));
  const ordered = layout.sections.flatMap((section) => [section.fieldIds, ...section.subsections.map(({ fieldIds }) => fieldIds)].flat());
  return ordered.flatMap((id) => {
    const field = byId.get(id);
    return field && field.required && !field.archived ? [{ id, name: field.name }] : [];
  });
}

/**
 * Who has completed each field: an entry with a value, or for a Choice field at least one selected option
 * (option rows leave with their options, so every stored choice is a current one).
 */
export function completions(tx: Transaction, communityId: string, fieldIds: string[]) {
  const byField = new Map<string, Set<string>>(fieldIds.map((id) => [id, new Set()]));
  if (fieldIds.length === 0) return byField;
  const entries = tx.select({ fieldId: profileDateEntry.fieldId, membershipId: profileDateEntry.membershipId }).from(profileDateEntry)
    .where(and(
      eq(profileDateEntry.communityId, communityId), inArray(profileDateEntry.fieldId, fieldIds), isNotNull(profileDateEntry.value),
    )).all();
  const choices = tx.select({ fieldId: profileFieldChoice.fieldId, membershipId: profileFieldChoice.membershipId }).from(profileFieldChoice)
    .where(and(eq(profileFieldChoice.communityId, communityId), inArray(profileFieldChoice.fieldId, fieldIds))).all();
  for (const { fieldId, membershipId } of [...entries, ...choices]) byField.get(fieldId)?.add(membershipId);
  return byField;
}

export function readRequired(tx: Transaction, communityId: string, membershipId: string, settings: ProfileDateSettings) {
  const required = requiredFields(settings);
  const done = completions(tx, communityId, required.map(({ id }) => id));
  const missing = required.filter(({ id }) => !done.get(id)?.has(membershipId));
  const dismissedIds = new Set(tx.select({ fieldId: profileRequiredDismissal.fieldId }).from(profileRequiredDismissal).where(and(
    eq(profileRequiredDismissal.communityId, communityId), eq(profileRequiredDismissal.membershipId, membershipId),
  )).all().map(({ fieldId }) => fieldId));
  return { missing, dismissed: missing.length > 0 && missing.every(({ id }) => dismissedIds.has(id)) };
}

/**
 * Guided setup's view of a member's fields: null when the community has none. Setup is done once every required field has a value,
 * or, where nothing is required, once the member has saved any field.
 */
export function profileFieldsSetUp(tx: Transaction, communityId: string, membershipId: string): boolean | null {
  const fields = tx.select({ id: profileDateField.id, required: profileDateField.required }).from(profileDateField)
    .where(and(eq(profileDateField.communityId, communityId), eq(profileDateField.archived, false))).all();
  if (fields.length === 0) return null;
  const done = completions(tx, communityId, fields.map(({ id }) => id));
  const filled = ({ id }: { id: string }) => done.get(id)?.has(membershipId) === true;
  const required = fields.filter((field) => field.required);
  return required.length > 0 ? required.every(filled) : fields.some(filled);
}
