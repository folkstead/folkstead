import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, eq } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { activePlatformAccount } from "./account-eligibility.js";
import { DATABASE } from "./database.js";
import type { Database } from "./database.js";
import { community, communityLogo, membership, user } from "./schema.js";

export function activeCommunityMember() {
  return and(eq(membership.status, "active"), activePlatformAccount());
}

export function activeCommunityAccount(accountId: string) {
  return and(eq(membership.accountId, accountId), activeCommunityMember());
}

export function missingCommunity() {
  return new NotFoundException({ code: "COMMUNITY_NOT_FOUND" });
}

@Injectable()
export class MembershipGuard {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  require(accountId: string, communityId: string, role?: "owner") {
    const access = this.activeMemberships(accountId, eq(community.id, communityId)).get();
    if (!access || (role && access.membership.role !== role)) throw missingCommunity();
    return access;
  }

  requireBySlug(accountId: string, slug: string) {
    const access = this.activeMemberships(accountId, eq(community.slug, slug)).get();
    if (!access) throw missingCommunity();
    return access;
  }

  list(accountId: string) {
    return this.activeMemberships(accountId).orderBy(community.name, community.id).all();
  }

  private activeMemberships(accountId: string, condition?: SQL) {
    return this.db.select({ community, membership, logo: { storageKey: communityLogo.storageKey } })
      .from(membership)
      .innerJoin(community, eq(membership.communityId, community.id))
      .leftJoin(communityLogo, eq(communityLogo.communityId, community.id))
      .innerJoin(user, eq(user.id, membership.accountId))
      .where(and(activeCommunityAccount(accountId), condition));
  }
}
