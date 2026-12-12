import { BadRequestException } from "@nestjs/common";
import { and, asc, eq, exists, inArray, not, notInArray, sql } from "drizzle-orm";
import { profileDateEntry, profileFieldChoice, profileFieldOption } from "../db/schema.js";
import type { Transaction } from "./profile-date-grants.js";

export interface ChoiceOption { id: string; label: string }

/** Options for every Choice field in a community, in option order. */
export function readOptions(tx: Transaction, communityId: string) {
  const byField = new Map<string, ChoiceOption[]>();
  const rows = tx.select().from(profileFieldOption).where(eq(profileFieldOption.communityId, communityId))
    .orderBy(asc(profileFieldOption.position), asc(profileFieldOption.id)).all();
  for (const { fieldId, id, label } of rows) {
    const options = byField.get(fieldId) ?? [];
    options.push({ id, label });
    byField.set(fieldId, options);
  }
  return byField;
}

const hasChoice = (communityId: string, fieldId: string, optionIds: string[]) => exists(
  sql`(select 1 from ${profileFieldChoice} where ${and(
    eq(profileFieldChoice.communityId, communityId),
    eq(profileFieldChoice.fieldId, fieldId),
    eq(profileFieldChoice.membershipId, profileDateEntry.membershipId),
    inArray(profileFieldChoice.optionId, optionIds),
  )})`,
);

/**
 * Saves a field's options in order. A removed option leaves members' choices in the same transaction:
 * affected entries get a new version, and an entry left with no choices is unpublished.
 */
export function saveOptions(tx: Transaction, communityId: string, fieldId: string, options: ChoiceOption[]) {
  options.forEach(({ id, label }, position) => {
    tx.insert(profileFieldOption).values({ id, communityId, fieldId, label, position }).onConflictDoUpdate({
      target: profileFieldOption.id, set: { label, position },
    }).run();
  });
  const kept = options.map(({ id }) => id);
  const removed = tx.select({ id: profileFieldOption.id }).from(profileFieldOption).where(and(
    eq(profileFieldOption.communityId, communityId), eq(profileFieldOption.fieldId, fieldId),
    notInArray(profileFieldOption.id, kept),
  )).all().map(({ id }) => id);
  if (removed.length === 0) return;
  const whereField = and(eq(profileDateEntry.communityId, communityId), eq(profileDateEntry.fieldId, fieldId));
  tx.update(profileDateEntry).set({ version: sql`${profileDateEntry.version} + 1` })
    .where(and(whereField, hasChoice(communityId, fieldId, removed))).run();
  tx.delete(profileFieldOption).where(inArray(profileFieldOption.id, removed)).run();
  tx.update(profileDateEntry).set({ shared: false }).where(and(
    whereField, eq(profileDateEntry.shared, true), not(hasChoice(communityId, fieldId, kept)),
  )).run();
}

/** A member's selected option IDs per Choice field. */
export function readChoices(tx: Transaction, communityId: string, membershipId: string) {
  const byField = new Map<string, Set<string>>();
  const rows = tx.select({ fieldId: profileFieldChoice.fieldId, optionId: profileFieldChoice.optionId }).from(profileFieldChoice)
    .where(and(eq(profileFieldChoice.communityId, communityId), eq(profileFieldChoice.membershipId, membershipId))).all();
  for (const { fieldId, optionId } of rows) {
    const picked = byField.get(fieldId) ?? new Set<string>();
    picked.add(optionId);
    byField.set(fieldId, picked);
  }
  return byField;
}

/** Every submitted option must be a current option of this field; IDs are never echoed back. */
export function requireFieldOptions(tx: Transaction, communityId: string, fieldId: string, optionIds: string[]) {
  const current = new Set(tx.select({ id: profileFieldOption.id }).from(profileFieldOption).where(and(
    eq(profileFieldOption.communityId, communityId), eq(profileFieldOption.fieldId, fieldId),
  )).all().map(({ id }) => id));
  if (optionIds.some((id) => !current.has(id))) {
    throw new BadRequestException({ code: "INVALID_INPUT", fieldErrors: { optionIds: ["Choose from the options shown."] } });
  }
}

export function replaceChoices(
  tx: Transaction, scope: { communityId: string; membershipId: string; fieldId: string }, optionIds: string[],
) {
  tx.delete(profileFieldChoice).where(and(
    eq(profileFieldChoice.communityId, scope.communityId), eq(profileFieldChoice.membershipId, scope.membershipId),
    eq(profileFieldChoice.fieldId, scope.fieldId),
  )).run();
  for (const optionId of optionIds) tx.insert(profileFieldChoice).values({ ...scope, optionId }).run();
}
