import { community, communityLogo } from "#platform/api/schema";
import { communityLogoVersion } from "./logo.service.js";

/** Columns a dashboard row reads of its community. Join `communityLogo` on the community id to fill `logoKey`. */
export const dashboardCommunityColumns = {
  communityId: community.id,
  communityName: community.name,
  communitySlug: community.slug,
  communityTheme: community.theme,
  logoKey: communityLogo.storageKey,
};

type DashboardCommunityRow = {
  communityId: string;
  communityName: string;
  communitySlug: string;
  communityTheme: typeof community.$inferSelect["theme"];
  logoKey: string | null;
};

/** The same theme and logo facts a community projection exposes, without the key that names the stored file. */
export function projectDashboardCommunity<Row extends DashboardCommunityRow>({ logoKey, ...row }: Row) {
  return logoKey === null
    ? { ...row, communityHasLogo: false as const }
    : { ...row, communityHasLogo: true as const, communityLogoVersion: communityLogoVersion(logoKey) };
}
