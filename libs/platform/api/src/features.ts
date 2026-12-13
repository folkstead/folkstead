import { eq } from "drizzle-orm";
import { areaOn, parseTabOrder } from "#contracts/areas";
import type { AreaId } from "#contracts/areas";
import { effectiveFeatures, featureRecords, parseFeatureAvailability, parseFeatureSwitches } from "#contracts/features";
import type { FeatureAccess, FeatureAvailabilities, FeatureId, FeatureSwitches } from "#contracts/features";
import type { Database } from "./database.js";
import { activeCommunityAccount, missingCommunity } from "./membership.guard.js";
import { community, membership, user } from "./schema.js";

/** The community columns that decide which features are on: the owner's choices, the plan, and what staff made available. */
export type FeatureRow = { featureSwitches: string; plan: string; featureAvailability: string };

/** The owner's stored choices. Bad text gives none, so a damaged value never breaks a community. */
export function storedFeatureSwitches({ featureSwitches }: FeatureRow): FeatureSwitches {
  try {
    return parseFeatureSwitches(JSON.parse(featureSwitches));
  } catch (error) {
    if (error instanceof SyntaxError) return {};
    throw error;
  }
}

/** The owner's stored tab order. Bad text gives none, like the switches. */
export function storedTabOrder({ tabOrder }: { tabOrder: string }): string[] {
  try {
    return parseTabOrder(JSON.parse(tabOrder));
  } catch (error) {
    if (error instanceof SyntaxError) return [];
    throw error;
  }
}

/** What staff decided per feature. Bad text gives none, like the switches. */
export function storedFeatureAvailability({ featureAvailability }: FeatureRow): FeatureAvailabilities {
  try {
    return parseFeatureAvailability(JSON.parse(featureAvailability));
  } catch (error) {
    if (error instanceof SyntaxError) return {};
    throw error;
  }
}

export function communityFeatureAccess(row: FeatureRow): FeatureAccess {
  return { plan: row.plan, availability: storedFeatureAvailability(row) };
}

/** Read from the row the membership check already loaded, so a switch costs no query. */
export function communityFeatures(row: FeatureRow): FeatureId[] {
  return effectiveFeatures(storedFeatureSwitches(row), featureRecords, communityFeatureAccess(row));
}

export function featureEnabled(row: FeatureRow, id: FeatureId): boolean {
  return communityFeatures(row).includes(id);
}

/** A feature that is off answers exactly as a missing community does. */
export function requireFeature(row: FeatureRow, id: FeatureId): void {
  if (!featureEnabled(row, id)) throw missingCommunity();
}

/** True when the area's switch is on (or the area is always on) for the community the row describes. */
export function areaEnabled(row: FeatureRow, areaId: AreaId): boolean {
  return areaOn(communityFeatures(row), areaId);
}

/**
 * The ids of the account's active communities where the area is on. One query; the switches are read in the application, so
 * nothing depends on a database's JSON functions. Takes the database or a transaction.
 */
export function communitiesWithArea(db: Pick<Database, "select">, accountId: string, area: AreaId): string[] {
  return db.select({ id: community.id, featureSwitches: community.featureSwitches, plan: community.plan, featureAvailability: community.featureAvailability }).from(membership)
    .innerJoin(user, eq(user.id, membership.accountId))
    .innerJoin(community, eq(community.id, membership.communityId))
    .where(activeCommunityAccount(accountId)).all()
    .filter((row) => areaEnabled(row, area)).map(({ id }) => id);
}
