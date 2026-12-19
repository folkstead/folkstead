import { Inject, Injectable } from "@nestjs/common";
import { and, asc, eq, sql } from "drizzle-orm";
import { communityAreas } from "#contracts/areas";
import { communityActivityLimit, communityActivityWindowMs } from "#communities/contracts";
import type { CommunitiesDashboard, CommunityActivityItem, CommunityHome, CommunityUnreadTotals } from "#communities/contracts";
import { activeCommunityAccount, areaEnabled, DATABASE, missingCommunity } from "#platform/api";
import type { Database } from "#platform/api";
import { community, memberReminder, membership, user } from "#platform/api/schema";
import { AREA_SOURCES, newestActivity } from "./area-sources.js";
import type { AreaSource, AreaTransaction } from "./area-sources.js";

/** What the areas give core for shared screens: a community's Home, the unread totals across communities, and the Communities Dashboard. */
@Injectable()
export class CommunityAreasService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(AREA_SOURCES) private readonly sources: readonly AreaSource[],
  ) {}

  /** One entry per area that is on and has Home data, in area order, and the newest activity across those areas. A source that throws fails the whole request. */
  home(accountId: string, communityId: string): CommunityHome {
    return this.db.transaction((tx) => {
      const row = tx.select({ membership, community }).from(membership)
        .innerJoin(user, eq(user.id, membership.accountId))
        .innerJoin(community, eq(community.id, membership.communityId))
        .where(and(activeCommunityAccount(accountId), eq(community.id, communityId))).get();
      if (!row) throw missingCommunity();
      const viewer = { ...row.membership, community: row.community };
      const since = new Date(Date.now() - communityActivityWindowMs);
      const areas: CommunityHome["areas"] = [];
      const activity: CommunityActivityItem[] = [];
      for (const { id } of communityAreas) {
        if (!areaEnabled(row.community, id)) continue;
        for (const source of this.sources) {
          if (source.area !== id) continue;
          if (source.home) areas.push({ id, data: source.home(tx, viewer) });
          if (source.activity) activity.push(...source.activity(tx, viewer, since, communityActivityLimit));
        }
      }
      const recentActivity = newestActivity(activity, communityActivityLimit);
      const reminders = tx.select({ id: memberReminder.id, kind: memberReminder.kind }).from(memberReminder).where(and(
        eq(memberReminder.communityId, communityId), eq(memberReminder.membershipId, row.membership.id), eq(memberReminder.pending, true),
      )).orderBy(memberReminder.kind).all()
        // A request to repeat setup shows as the setup card, which reads its own state.
        .flatMap(({ id, kind }) => kind === "setup" ? [] : [{ id, kind }]);
      return { areas, recentActivity, ...(reminders.length ? { reminders } : {}) };
    });
  }

  /**
   * The Communities Dashboard in one read: each area that is on in some of the account's active communities adds its sections,
   * from just those communities. An area that is on nowhere is not asked. A source that throws fails the whole request.
   */
  dashboard(accountId: string): CommunitiesDashboard {
    return this.db.transaction((tx) => {
      const rows = this.activeMemberships(tx, accountId);
      const page: CommunitiesDashboard = { hasCommunities: rows.length > 0, upcoming: [], upcomingTotal: 0, needsReply: [], needsReplyTotal: 0, unreadAnnouncements: [], unreadCommunityChat: [] };
      for (const source of this.sources) {
        if (!source.dashboard) continue;
        const members = rows.filter((row) => areaEnabled(row.community, source.area)).map((row) => ({ ...row.member, community: row.community }));
        if (members.length > 0) Object.assign(page, source.dashboard(tx, members));
      }
      return page;
    });
  }

  /** Unread per active community of the account, summed over the areas that are on there; communities with none are omitted. */
  unreadTotals(accountId: string): CommunityUnreadTotals {
    return this.db.transaction((tx) => {
      const rows = this.activeMemberships(tx, accountId);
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

  // The account's active memberships with their communities, in the order core lists communities: name, then slug.
  private activeMemberships(tx: AreaTransaction, accountId: string) {
    return tx.select({ member: membership, community }).from(membership)
      .innerJoin(user, eq(user.id, membership.accountId))
      .innerJoin(community, eq(community.id, membership.communityId))
      .where(activeCommunityAccount(accountId))
      .orderBy(asc(sql`${community.name} collate nocase`), asc(community.slug)).all();
  }
}
