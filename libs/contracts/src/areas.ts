import type { z } from "zod";
import type { communityRoleSchema } from "./community.js";
import { featureRecords } from "./features.js";
import type { FeatureContributions, FeatureId } from "./features.js";

/** The places a community's tabs lead to, in today's tab order. */
export const areaIds = ["home", "meetups", "chat", "discussions", "members", "profile", "admin"] as const;
export type AreaId = (typeof areaIds)[number];

/**
 * One record per area. `feature` names the feature record that switches the area and supplies its contributions; `null` means always on
 * (core, or not switchable yet), and then the area carries its own `contributes`.
 *
 * Slices 7 to 9 make Discussions, Meetups, and Chat switchable: add a feature record, move the area's `contributes` into it, and name the
 * feature here. Tabs, Home, unread totals, and the switcher then follow the switch with no other change.
 */
export interface AreaRecordOf<Id extends string, Feature extends string> {
  id: Id;
  feature: Feature | null;
  /** Only a community owner sees the area. */
  ownerOnly?: true;
  contributes?: FeatureContributions;
}

export const areaRecords: readonly AreaRecordOf<AreaId, FeatureId>[] = [
  { id: "home", feature: null, contributes: { tab: { label: "Home", path: "home" } } },
  {
    id: "meetups",
    feature: null,
    contributes: {
      tab: { label: "Meetups", path: "meetups" },
      homeCards: [{ id: "next-meetup", slot: "main" }, { id: "meetup-updates", slot: "main" }, { id: "needs-your-reply", slot: "grouped" }],
    },
  },
  {
    id: "chat",
    feature: null,
    contributes: { tab: { label: "Chat", path: "chat" }, homeCards: [{ id: "unread-feeds", slot: "grouped" }], unread: true },
  },
  {
    id: "discussions",
    feature: null,
    contributes: { tab: { label: "Discussions", path: "conversations" }, homeCards: [{ id: "discussions-link", slot: "aside" }] },
  },
  { id: "members", feature: "members-directory" },
  { id: "profile", feature: null, contributes: { tab: { label: "Profile", path: "profile" } } },
  { id: "admin", feature: null, ownerOnly: true, contributes: { tab: { label: "Admin", path: "admin" } } },
];

/** An area with its contributions in hand, wherever they came from. */
export interface ResolvedArea<Id extends string = AreaId> {
  id: Id;
  feature: string | null;
  ownerOnly: boolean;
  contributes: FeatureContributions;
}

/** Joins each area to its feature's contributions. Throws when a feature has no record, or an area has both or neither source. */
export function resolveAreas<Id extends string, Feature extends string>(
  areas: readonly AreaRecordOf<Id, Feature>[],
  records: readonly { id: string; contributes: FeatureContributions }[],
): ResolvedArea<Id>[] {
  return areas.map((area) => {
    const own = area.contributes;
    if (area.feature === null) {
      if (own === undefined) throw new Error(`Area "${area.id}" has no feature and no contributions of its own.`);
      return { id: area.id, feature: null, ownerOnly: area.ownerOnly === true, contributes: own };
    }
    if (own !== undefined) throw new Error(`Area "${area.id}" names feature "${area.feature}" and also has its own contributions.`);
    const record = records.find(({ id }) => id === area.feature);
    if (record === undefined) throw new Error(`Area "${area.id}" names feature "${area.feature}", which has no record.`);
    return { id: area.id, feature: area.feature, ownerOnly: area.ownerOnly === true, contributes: record.contributes };
  });
}

export const communityAreas: readonly ResolvedArea[] = resolveAreas(areaRecords, featureRecords);

/** The first three tabs fill the phone bar and the rest go under More (decision 10). */
export const phoneBarTabs = 3;

type CommunityRole = z.infer<typeof communityRoleSchema>;
/** What the helpers read of a community: its effective features and the signed-in member's role. */
export interface AreaCommunity {
  features: readonly string[];
  membership: { role: CommunityRole };
}

/** True when the area exists and its feature is null or on. Switch only; the role is not considered. */
export function areaOn(features: readonly string[], id: string, areas: readonly ResolvedArea<string>[] = communityAreas): boolean {
  const area = areas.find((candidate) => candidate.id === id);
  return area !== undefined && (area.feature === null || features.includes(area.feature));
}

/** Areas that are on and, when owner-only, only for an owner; in list order. */
export function enabledAreas(community: AreaCommunity): ResolvedArea[];
export function enabledAreas<Id extends string>(community: AreaCommunity, areas: readonly ResolvedArea<Id>[]): ResolvedArea<Id>[];
export function enabledAreas(community: AreaCommunity, areas: readonly ResolvedArea<string>[] = communityAreas): ResolvedArea<string>[] {
  return areas.filter((area) => areaOn(community.features, area.id, areas) && (!area.ownerOnly || community.membership.role === "owner"));
}

export interface CommunityTab<Id extends string = AreaId> {
  area: Id;
  label: string;
  path: string;
}

/** Tabs of the enabled areas that have one, in order. Slice 4 passes the owner's order here. */
export function communityTabs(community: AreaCommunity): CommunityTab[];
export function communityTabs<Id extends string>(community: AreaCommunity, areas: readonly ResolvedArea<Id>[]): CommunityTab<Id>[];
export function communityTabs(community: AreaCommunity, areas: readonly ResolvedArea<string>[] = communityAreas): CommunityTab<string>[] {
  return enabledAreas(community, areas).flatMap(({ id, contributes }) => (contributes.tab ? [{ area: id, ...contributes.tab }] : []));
}

export interface HomeCardRef<Id extends string = AreaId> {
  area: Id;
  id: string;
}

/** Cards for one Home slot from the enabled areas, in area order then card order. */
export function homeCards(community: AreaCommunity, slot: "main" | "grouped" | "aside"): HomeCardRef[];
export function homeCards<Id extends string>(community: AreaCommunity, slot: "main" | "grouped" | "aside", areas: readonly ResolvedArea<Id>[]): HomeCardRef<Id>[];
export function homeCards(community: AreaCommunity, slot: "main" | "grouped" | "aside", areas: readonly ResolvedArea<string>[] = communityAreas): HomeCardRef<string>[] {
  return enabledAreas(community, areas).flatMap(({ id, contributes }) =>
    (contributes.homeCards ?? []).filter((card) => card.slot === slot).map((card) => ({ area: id, id: card.id })));
}

/** The area whose tab path equals `path`: a URL's section after `/c/:slug/`. */
export function areaForPath(path: string): ResolvedArea | undefined;
export function areaForPath<Id extends string>(path: string, areas: readonly ResolvedArea<Id>[]): ResolvedArea<Id> | undefined;
export function areaForPath(path: string, areas: readonly ResolvedArea<string>[] = communityAreas): ResolvedArea<string> | undefined {
  return areas.find(({ contributes }) => contributes.tab?.path === path);
}
