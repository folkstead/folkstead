import { ConflictException, Inject, Injectable } from "@nestjs/common";
import { and, eq, inArray } from "drizzle-orm";
import type { MemberAccessEntry, MemberAccessList, MemberDirectory, UpdateMemberAccess } from "../../../../libs/contracts/src/members.js";
import { activeCommunityMember, MembershipGuard, missingCommunity } from "../communities/membership.guard.js";
import { DATABASE } from "../db/database.js";
import type { AppDatabase } from "../db/database.js";
import { membership, user } from "../db/schema.js";
import { revokeReceivedGrants } from "../profile-dates/profile-date-grants.js";

@Injectable()
export class MembersService {
  constructor(
    @Inject(DATABASE) private readonly db: AppDatabase,
    @Inject(MembershipGuard) private readonly memberships: MembershipGuard,
  ) {}

  list(accountId: string, communityId: string): MemberDirectory {
    const viewer = this.memberships.require(accountId, communityId);
    const rows = this.db.select({ membershipId: membership.id, displayName: membership.displayName, role: membership.role })
      .from(membership)
      .innerJoin(user, eq(user.id, membership.accountId))
      .where(and(eq(membership.communityId, communityId), activeCommunityMember())).all();
    const collator = new Intl.Collator(undefined, { sensitivity: "base" });
    return {
      viewerMembershipId: viewer.membership.id,
      members: rows.map(({ role, ...entry }) => ({ ...entry, owner: role === "owner" }))
        .sort((left, right) => collator.compare(left.displayName, right.displayName) || left.membershipId.localeCompare(right.membershipId)),
    };
  }

  listAccess(accountId: string, communityId: string): MemberAccessList {
    this.memberships.require(accountId, communityId, "owner");
    const rows = this.db.select({
      membershipId: membership.id,
      displayName: membership.displayName,
      role: membership.role,
      status: membership.status,
      accessVersion: membership.accessVersion,
    }).from(membership).where(and(
      eq(membership.communityId, communityId),
      inArray(membership.status, ["active", "suspended"]),
    )).all();
    const collator = new Intl.Collator(undefined, { sensitivity: "base" });
    const members = rows.flatMap<MemberAccessEntry>((row) => {
      if (row.status === "revoked") return [];
      return [{
        membershipId: row.membershipId,
        displayName: row.displayName,
        role: row.role,
        status: row.status,
        accessVersion: row.accessVersion,
      }];
    });
    return {
      members: members.sort((left, right) => collator.compare(left.displayName, right.displayName)
        || left.membershipId.localeCompare(right.membershipId)),
    };
  }

  updateAccess(
    accountId: string,
    communityId: string,
    membershipId: string,
    input: UpdateMemberAccess,
  ): MemberAccessEntry {
    return this.db.transaction((tx) => {
      const actor = tx.select({ id: membership.id }).from(membership)
        .innerJoin(user, eq(user.id, membership.accountId))
        .where(and(
          eq(membership.accountId, accountId),
          eq(membership.communityId, communityId),
          eq(membership.role, "owner"),
          activeCommunityMember(),
        )).get();
      if (!actor) throw missingCommunity();
      const target = tx.select({
        membershipId: membership.id,
        displayName: membership.displayName,
        role: membership.role,
        status: membership.status,
        accessVersion: membership.accessVersion,
        emailVerified: user.emailVerified,
        accountStatus: user.status,
      }).from(membership).innerJoin(user, eq(user.id, membership.accountId)).where(and(
        eq(membership.communityId, communityId), eq(membership.id, membershipId),
      )).get();
      if (!target || target.role !== "member" || target.status === "revoked") throw missingCommunity();
      if (target.accessVersion !== input.expectedAccessVersion || target.status === input.status) {
        throw new ConflictException({ code: "MEMBER_ACCESS_STALE" });
      }
      if (input.status === "active" && (!target.emailVerified || target.accountStatus !== "active")) {
        throw new ConflictException({ code: "MEMBER_ACCESS_UNAVAILABLE" });
      }
      const accessVersion = target.accessVersion + 1;
      tx.update(membership).set({ status: input.status, accessVersion }).where(and(
        eq(membership.communityId, communityId),
        eq(membership.id, membershipId),
        eq(membership.status, target.status),
        eq(membership.accessVersion, target.accessVersion),
      )).run();
      if (input.status === "suspended") revokeReceivedGrants(tx, communityId, membershipId);
      return {
        membershipId: target.membershipId,
        displayName: target.displayName,
        role: target.role,
        status: input.status,
        accessVersion,
      };
    }, { behavior: "immediate" });
  }
}
