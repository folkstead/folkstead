import { ConflictException, Inject, Injectable } from "@nestjs/common";
import { and, eq, inArray } from "drizzle-orm";
import type { MemberAccessEntry, MemberAccessList, MemberDirectory, UpdateMemberAccess } from "#members/contracts";
import { activeCommunityMember, MemberBadges, MemberLifecycle, MembershipGuard, missingCommunity, DATABASE, photoVersion, requireFeature } from "#platform/api";
import type { Database, FeatureRow } from "#platform/api";
import { memberPhoto, membership, user } from "#platform/api/schema";

@Injectable()
export class MembersService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(MembershipGuard) private readonly memberships: MembershipGuard,
    @Inject(MemberBadges) private readonly memberBadges: MemberBadges,
    @Inject(MemberLifecycle) private readonly lifecycle: MemberLifecycle,
  ) {}

  // The Members tab. Off hides this list only; people can still be chosen (choices) and profiles still open.
  list(accountId: string, communityId: string): MemberDirectory {
    const viewer = this.memberships.require(accountId, communityId);
    requireFeature(viewer.community, "members-directory");
    return this.directory(viewer);
  }

  // The same people for features that pick them, such as New Message and Selected Members; they stay open with the directory off.
  choices(accountId: string, communityId: string): MemberDirectory {
    return this.directory(this.memberships.require(accountId, communityId));
  }

  private directory(viewer: { community: FeatureRow & { id: string }; membership: { id: string } }): MemberDirectory {
    const communityId = viewer.community.id;
    const rows = this.db.select({ membershipId: membership.id, displayName: membership.displayName, role: membership.role, storageKey: memberPhoto.storageKey })
      .from(membership)
      .innerJoin(user, eq(user.id, membership.accountId))
      .leftJoin(memberPhoto, eq(memberPhoto.membershipId, membership.id))
      .where(and(eq(membership.communityId, communityId), activeCommunityMember())).all();
    const collator = new Intl.Collator(undefined, { sensitivity: "base" });
    const badges = this.memberBadges.for(this.db, viewer.community, {
      viewerId: viewer.membership.id, subjectIds: rows.map(({ membershipId }) => membershipId), now: new Date(),
    });
    return {
      viewerMembershipId: viewer.membership.id,
      members: rows.map(({ role, storageKey, ...entry }) => ({
        ...entry, owner: role === "owner", photoVersion: storageKey === null ? null : photoVersion(storageKey),
        badges: badges.get(entry.membershipId) ?? [],
      }))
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
      if (input.status === "suspended") {
        // What each part of the app withdraws from a suspended member, such as the dates shared with them, in this transaction.
        this.lifecycle.suspended(tx, { communityId, membershipId });
      }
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
