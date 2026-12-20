// Communities on the API: creating a community, its settings and logo, a member's list of communities, Home, unread totals, the overview and the
// Communities Dashboard (composed from the areas' sources), and the helpers other features use to show a community on a dashboard and to keep display names unique.
export { CommunitiesModule } from "./communities.module.js";
export { AREA_SOURCES, areaSourcesFrom, newestActivity, quietAreaSources } from "./area-sources.js";
export type { AreaMember, AreaSource, AreaTransaction } from "./area-sources.js";
export { CommunitiesService } from "./communities.service.js";
export type { CommunityCreatedHook } from "./communities.service.js";
export { dashboardCommunityColumns, projectDashboardCommunity } from "./dashboard-community.js";
export { assertDisplayNameAvailable, displayNameInUse } from "./display-names.js";
export { accountEligibleToJoin } from "./email-policy.js";
export { logoMaxBytes } from "./logo.service.js";
export { communityHelp, communityPages } from "./schema.js";
