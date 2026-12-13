import { effectiveFeatures, parseFeatureSwitches } from "#contracts/features";
import type { FeatureId, FeatureSwitches } from "#contracts/features";
import { missingCommunity } from "./membership.guard.js";

type FeatureRow = { featureSwitches: string };

/** The owner's stored choices. Bad text gives none, so a damaged value never breaks a community. */
export function storedFeatureSwitches({ featureSwitches }: FeatureRow): FeatureSwitches {
  try {
    return parseFeatureSwitches(JSON.parse(featureSwitches));
  } catch (error) {
    if (error instanceof SyntaxError) return {};
    throw error;
  }
}

/** Read from the row the membership check already loaded, so a switch costs no query. */
export function communityFeatures(row: FeatureRow): FeatureId[] {
  return effectiveFeatures(storedFeatureSwitches(row));
}

export function featureEnabled(row: FeatureRow, id: FeatureId): boolean {
  return communityFeatures(row).includes(id);
}

/** A feature that is off answers exactly as a missing community does. */
export function requireFeature(row: FeatureRow, id: FeatureId): void {
  if (!featureEnabled(row, id)) throw missingCommunity();
}
