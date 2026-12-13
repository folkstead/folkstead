import { effectiveFeatures, featureRecords, parseFeatureAvailability, parseFeatureSwitches } from "#contracts/features";
import type { FeatureAccess, FeatureAvailabilities, FeatureId, FeatureSwitches } from "#contracts/features";
import { missingCommunity } from "./membership.guard.js";

type FeatureRow = { featureSwitches: string; plan: string; featureAvailability: string };

/** The owner's stored choices. Bad text gives none, so a damaged value never breaks a community. */
export function storedFeatureSwitches({ featureSwitches }: FeatureRow): FeatureSwitches {
  try {
    return parseFeatureSwitches(JSON.parse(featureSwitches));
  } catch (error) {
    if (error instanceof SyntaxError) return {};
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
