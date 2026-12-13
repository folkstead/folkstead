import { Inject, Injectable } from "@nestjs/common";
import { and, asc, eq, sql } from "drizzle-orm";
import { communityAreas } from "#contracts/areas";
import type { CommunityHome, CommunityUnreadTotals } from "#communities/contracts";
import { activeCommunityAccount, areaEnabled, DATABASE, missingCommunity } from "#platform/api";
import type { Database } from "#platform/api";
import { community, membership, user } from "#platform/api/schema";
import { AREA_SOURCES } from "./area-sources.js";
import type { AreaSource } from "./area-sources.js";

/** What the areas give core for shared screens: a community's Home, and the unread totals across communities. */
@Injectable()
export class CommunityAreasService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(AREA_SOURCES) private readonly sources: readonly AreaSource[],
  ) {}

  /** One entry per area that is on and has Home data, in area order. A source that throws fails the whole request. */
  home(accountId: string, communityId: string): CommunityHome {
    return this.db.transaction((tx) => {
      const row = tx.select({ membership, community }).from(membership)
        .innerJoin(user, eq(user.id, membership.accountId))
        .innerJoin(community, eq(community.id, membership.communityId))
        .where(and(activeCommunityAccount(accountId), eq(community.id, communityId))).get();
      if (!row) throw missingCommunity();
      const areas: CommunityHome["areas"] = [];
      for (const { id } of communityAreas) {
        for (const source of this.sources) {
          if (source.area === id && source.home && areaEnabled(row.community, id)) areas.push({ id, data: source.home(tx, { ...row.membership, community: row.community }) });
        }
      }
      return { areas };
    });
  }

  /** Unread per active community of the account, summed over the areas that are on there; communities with none are omitted. */
  unreadTotals(accountId: string): CommunityUnreadTotals {
    return this.db.transaction((tx) => {
      const rows = tx.select({ member: membership, community }).from(membership)
        .innerJoin(user, eq(user.id, membership.accountId))
        .innerJoin(community, eq(community.id, membership.communityId))
        .where(activeCommunityAccount(accountId))
        .orderBy(asc(sql`${community.name} collate nocase`), asc(community.slug)).all();
      const sums = new Map<string, number>();
      for (const source of this.sources) {
        if (!source.unread) continue;
        const members = rows.filter((row) => areaEnabled(row.community, source.area)).map((row) => ({ ...row.member, community: row.community }));
        if (members.length === 0) continue;
        for (const [memberId, unread] of source.unread(tx, members)) sums.set(memberId, (sums.get(memberId) ?? 0) + unread);
      }
      return rows.flatMap(({ member, community: { slug } }) => {
        const unread = sums.get(member.id) ?? 0;
        return unread > 0 ? [{ communitySlug: slug, unread }] : [];
      });
    });
  }
}
