import type { FeatureId } from "#contracts/features";
import { directoryBadges, mondayAfternoon, optInToCall, profileBadges } from "../testing/community-world.js";
import type { Person } from "../testing/community-world.js";
import type { TestApp } from "../testing/test-app.js";

/** A member of the community a suite case runs in. */
export interface SuiteMember extends Person { membershipId: string }

export interface SuiteWorld { app: TestApp; communityId: string }

/**
 * One feature's part in the shared suite (decision 25). A feature joins the suite by adding one entry to {@link featureSuite}: its endpoints, and,
 * when it adds something about a member to a shared screen, how to set that up and how to read it back. feature-suite.spec.ts runs every case
 * for every entry on the whole app, and fails if a feature id has no entry.
 */
export interface FeatureSuiteEntry {
  id: FeatureId;
  /** The feature's own endpoints. Each answers 404 COMMUNITY_NOT_FOUND when the feature is off and `status` (200 by default) when it is on. */
  endpoints: readonly {
    method: "GET" | "PUT" | "POST" | "PATCH" | "DELETE";
    /** The whole path, `memberId` being the membership of the member who calls it. */
    path: (world: { communityId: string; memberId: string }) => string;
    /** A valid body, so a refusal can only be the feature being off. */
    json?: object;
    status?: number;
  }[];
  /** For a feature that adds something about a member to a shared screen. */
  contribution?: {
    /** The moment at which a member who contributes shows it, for a contribution that depends on the time. The suite fakes the clock to it. */
    at?: Date;
    /** Makes `subject` contribute in this community. Direct database setup is fine, and runs whether the feature is on or off. */
    setUp: (world: SuiteWorld, subject: SuiteMember) => void | Promise<void>;
    /** For each shared screen the contribution can appear on, whether `viewer` is shown it about `subject` in this community. */
    seenOn: (world: SuiteWorld, viewer: SuiteMember, subject: SuiteMember) => Promise<boolean[]>;
  };
}

export const featureSuite: readonly FeatureSuiteEntry[] = [
  {
    id: "members-directory",
    endpoints: [{ method: "GET", path: ({ communityId }) => "/api/communities/" + communityId + "/members" }],
  },
  {
    id: "available-to-call",
    endpoints: [
      { method: "GET", path: ({ communityId }) => "/api/communities/" + communityId + "/available-to-call/me" },
      { method: "PUT", path: ({ communityId }) => "/api/communities/" + communityId + "/available-to-call/me", json: { on: false } },
    ],
    contribution: {
      at: mondayAfternoon,
      setUp: ({ app, communityId }, subject) => optInToCall(app, communityId, subject.membershipId, subject.accountId),
      // The profile and the choices list, which both open with the directory off.
      seenOn: async ({ app, communityId }, viewer, subject) => [
        (await profileBadges(app, communityId, viewer, subject.membershipId))?.includes("available-to-call") ?? false,
        (await directoryBadges(app, communityId, viewer, "/members/choices")).get(subject.membershipId)?.includes("available-to-call") ?? false,
      ],
    },
  },
];
