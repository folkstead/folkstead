import type { PreparedProfiles } from "./prepare-profiles.js";
import type { ProfileDestinationCounts } from "./write-profiles.js";

const emptyProfiles: ProfileDestinationCounts = {
  profileFields: 0, profileOptions: 0, profileEntries: 0, profileChoices: 0, contactGrants: 0,
  celebrationConsents: 0, profileBlocks: 0, profilePhotos: 0, blockOnlyConversations: 0, directConversations: 0,
};

export function profileReport(outcome: "committed" | "dry-run" | "refused", prepared: PreparedProfiles, checked?: ProfileDestinationCounts) {
  const disposition = (kind: keyof PreparedProfiles["tallies"], omitted = 0) => {
    const source = prepared.tallies[kind];
    const mapped = outcome === "refused" ? 0 : prepared.mapped[kind];
    return { source, mapped, omitted, unresolved: source - mapped - omitted };
  };
  return {
    counts: {
      profileValues: disposition("profileValues"), profileChoices: disposition("profileChoices"),
      contactAudiences: disposition("contactAudiences"), contactGrants: disposition("contactGrants", prepared.withdrawnGrants),
      profileDateShares: disposition("profileDateShares"), celebrationConsents: disposition("celebrationConsents"),
      profileBlocks: disposition("profileBlocks"), profilePhotos: disposition("profilePhotos"),
    },
    issues: prepared.issues,
    checkedDestination: checked ?? emptyProfiles,
    destination: outcome === "committed" ? checked ?? emptyProfiles : emptyProfiles,
  };
}
