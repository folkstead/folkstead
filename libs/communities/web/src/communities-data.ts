import { communitiesSchema } from "@folkstead/contracts/community";
import type { Community } from "@folkstead/contracts/community";
import { accountSetupSchema } from "@folkstead/contracts/setup";
import { communitiesDashboardSchema, communitiesOverviewSchema } from "#communities/contracts";
import type { CommunitiesDashboard, CommunitiesOverview } from "#communities/contracts";
import { api } from "#platform/web";

/** What Your Communities shows. The list is the page; the rest adds to it and is left out when it cannot be read. */
export interface CommunitiesData {
  list: Community[];
  setupOpen: boolean;
  overview: CommunitiesOverview | undefined;
  week: CommunitiesDashboard | undefined;
}

/** What waits in each of the member's communities: unread, replies needed, and the next confirmed start. */
export function readCommunitiesOverview(signal: AbortSignal) {
  return api("/api/me/communities/overview", communitiesOverviewSchema, { signal, cache: "no-store" });
}

export async function readCommunities(signal: AbortSignal): Promise<CommunitiesData> {
  const none = () => undefined;
  const [list, setupOpen, overview, week] = await Promise.all([
    api("/api/me/communities", communitiesSchema, { signal }),
    api("/api/account/setup", accountSetupSchema, { signal, cache: "no-store" }).then(({ complete }) => !complete, () => false),
    readCommunitiesOverview(signal).catch(none),
    api("/api/me/communities/dashboard", communitiesDashboardSchema, { signal, cache: "no-store" }).catch(none),
  ]);
  return { list, setupOpen, overview, week };
}
