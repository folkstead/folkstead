import { BadRequestException, ConflictException, Inject, Injectable } from "@nestjs/common";
import { and, eq, inArray } from "drizzle-orm";
import { memberRemovalReasonLabels } from "#members/contracts";
import type { MemberAccessEntry, MemberAccessList, MemberBlockStatus, MemberDirectory, RemoveMembership, UpdateMemberAccess, UpdateMemberRole } from "#members/contracts";
import { MESSAGE_PHOTOS } from "#messaging/api";
import type { MessagePhotos } from "#messaging/api";
import { activeCommunityMember, clearSwitchingPrompt, communityActivityClaim, findActivePlatformAccount, MEMBER_BLOCKS, MemberAccessStatuses, MemberBadges, MemberLifecycle, MembershipGuard, missingCommunity, DATABASE, photoVersion, recordCommunityActivity, recordSwitchingPrompt, requireFeature } from "#platform/api";
import type { Database, FeatureRow, MemberBlocks } from "#platform/api";
import { memberPhoto, memberReminder, membership, user } from "#platform/api/schema";
import { ProfilePhotoService } from "./profile-photo.service.js";

@Injectable()
export class MembersService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(MembershipGuard) private readonly memberships: MembershipGuard,
    @Inject(MEMBER_BLOCKS) private readonly blocks: MemberBlocks,
    @Inject(MemberBadges) private readonly memberBadges: MemberBadges,
    @Inject(MemberAccessStatuses) private readonly accessStatuses: MemberAccessStatuses,
    @Inject(MemberLifecycle) private readonly lifecycle: MemberLifecycle,
    @Inject(ProfilePhotoService) private readonly photos: ProfilePhotoService,
    @Inject(MESSAGE_PHOTOS) private readonly messagePhotos: MessagePhotos,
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

  // Community-scoped block/unblock from a member's profile. Works even while Direct Messages is off.
  setBlocked(accountId: string, communityId: string, membershipId: string, blocked: boolean): MemberBlockStatus {
    return this.db.transaction((tx) => {
      const { membership: viewer } = this.memberships.require(accountId, communityId);
      if (membershipId === viewer.id) throw new BadRequestException({ code: "MEMBER_BLOCK_SELF" });
      const target = tx.select({ id: membership.id }).from(membership)
        .innerJoin(user, eq(user.id, membership.accountId))
        .where(and(eq(membership.communityId, communityId), eq(membership.id, membershipId), activeCommunityMember())).get();
      if (!target) throw missingCommunity();
      const changed = this.blocks.setBlocked?.(tx, { communityId, blockerId: viewer.id, blockedId: target.id, blocked }) ?? false;
      if (blocked && changed) {
        this.lifecycle.blocked(tx, { communityId, blockerId: viewer.id, blockedId: target.id });
      }
      return { blockedByMe: blocked };
    }, { behavior: "immediate" });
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
        ...entry, owner: role === "owner", ...(role === "admin" ? { admin: true as const } : {}), photoVersion: storageKey === null ? null : photoVersion(storageKey),
        badges: badges.get(entry.membershipId) ?? [],
      }))
        .sort((left, right) => collator.compare(left.displayName, right.displayName) || left.membershipId.localeCompare(right.membershipId)),
    };
  }

  listAccess(accountId: string, communityId: string): MemberAccessList {
    const { community } = this.memberships.require(accountId, communityId, "admin");
    const rows = this.db.select({
      membershipId: membership.id,
      displayName: membership.displayName,
      role: membership.role,
      status: membership.status,
      accessVersion: membership.accessVersion,
      lastActiveOn: membership.lastActiveOn,
      setupCompletedAt: membership.setupCompletedAt,
    }).from(membership).where(and(
      eq(membership.communityId, communityId),
      inArray(membership.status, ["active", "suspended"]),
    )).all();
    const reprompted = new Set(this.db.select({ membershipId: memberReminder.membershipId }).from(memberReminder).where(and(
      eq(memberReminder.communityId, communityId), eq(memberReminder.kind, "setup"), eq(memberReminder.pending, true),
    )).all().map(({ membershipId }) => membershipId));
    const statuses = this.accessStatuses.for(this.db, { community, subjectIds: rows.map(({ membershipId }) => membershipId), now: new Date() });
    const collator = new Intl.Collator(undefined, { sensitivity: "base" });
    const members = rows.flatMap<MemberAccessList["members"][number]>((row) => {
      const status = statuses.get(row.membershipId);
      if (row.status === "revoked" || !status) return [];
      return [{
        membershipId: row.membershipId,
        displayName: row.displayName,
        role: row.role,
        status: row.status,
        accessVersion: row.accessVersion,
        lastActiveOn: row.lastActiveOn,
        setupStatus: reprompted.has(row.membershipId) ? "reprompted" : row.setupCompletedAt ? "complete" : "pending",
        usualTimesSet: status.usualTimesSet,
        notificationsStatus: status.notificationsStatus,
      }];
    });
    return {
      members: members.sort((left, right) => collator.compare(left.displayName, right.displayName)
        || left.membershipId.localeCompare(right.membershipId)),
    };
  }

  recordActivity(account: { id: string; sessionId: string }, communityId: string, claim: string) {
    this.db.transaction((tx) => {
      const access = this.memberships.require(account.id, communityId);
      if (claim !== communityActivityClaim(account.sessionId, access.membership.id)) {
        throw new ConflictException({ code: "COMMUNITY_ACTIVITY_STALE" });
      }
      const lastActiveOn = new Intl.DateTimeFormat("en-CA", {
        timeZone: access.community.timeZone, year: "numeric", month: "2-digit", day: "2-digit",
      }).format(new Date());
      if (access.membership.lastActiveOn === lastActiveOn) return;
      tx.update(membership).set({ lastActiveOn })
        .where(and(eq(membership.communityId, communityId), eq(membership.id, access.membership.id))).run();
    }, { behavior: "immediate" });
  }

  updateAccess(
    accountId: string,
    communityId: string,
    membershipId: string,
    input: UpdateMemberAccess,
  ): MemberAccessEntry {
    return this.db.transaction((tx) => {
      const { membership: actor } = this.memberships.require(accountId, communityId, "admin");
      const target = this.accessTarget(tx, communityId, membershipId);
      if (target.role === "owner" || (target.role === "admin" && actor.role !== "owner")) throw missingCommunity();
      if (target.accessVersion !== input.expectedAccessVersion || target.status === input.status) {
        throw new ConflictException({ code: "MEMBER_ACCESS_STALE" });
      }
      if (input.status === "active" && !findActivePlatformAccount(tx, target.accountId)) {
        throw new ConflictException({ code: "MEMBER_ACCESS_UNAVAILABLE" });
      }
      const accessVersion = target.accessVersion + 1;
      const role = input.status === "suspended" ? "member" : target.role;
      const updated = tx.update(membership).set({ role, status: input.status, accessVersion }).where(and(
        eq(membership.communityId, communityId),
        eq(membership.id, membershipId),
        eq(membership.status, target.status),
        eq(membership.accessVersion, target.accessVersion),
      )).run();
      if (!updated.changes) throw new ConflictException({ code: "MEMBER_ACCESS_STALE" });
      if (input.status === "suspended") {
        tx.update(memberReminder).set({ pending: false }).where(and(
          eq(memberReminder.communityId, communityId), eq(memberReminder.membershipId, membershipId), eq(memberReminder.pending, true),
        )).run();
        // What each part of the app withdraws from a suspended member, such as the dates shared with them, in this transaction.
        this.lifecycle.suspended(tx, { communityId, membershipId });
      } else {
        recordSwitchingPrompt(tx, target.accountId, membershipId);
      }
      const event = { communityId, actorId: actor.id, subjectId: membershipId };
      if (role !== target.role) recordCommunityActivity(tx, { ...event, kind: "admin-revoked" });
      recordCommunityActivity(tx, { ...event, kind: input.status === "suspended" ? "member-suspended" : "member-restored" });
      return {
        membershipId: target.membershipId,
        displayName: target.displayName,
        role,
        status: input.status,
        accessVersion,
      };
    }, { behavior: "immediate" });
  }

  updateRole(accountId: string, communityId: string, membershipId: string, input: UpdateMemberRole): MemberAccessEntry {
    return this.db.transaction((tx) => {
      const { membership: actor } = this.memberships.require(accountId, communityId, "owner");
      const target = this.accessTarget(tx, communityId, membershipId);
      if (target.role === "owner" || target.status !== "active" || !findActivePlatformAccount(tx, target.accountId)) {
        throw missingCommunity();
      }
      if (target.accessVersion !== input.expectedAccessVersion) throw new ConflictException({ code: "MEMBER_ACCESS_STALE" });
      const accessVersion = target.accessVersion + Number(target.role !== input.role);
      if (target.role !== input.role) {
        const updated = tx.update(membership).set({ role: input.role, accessVersion }).where(and(
          eq(membership.communityId, communityId), eq(membership.id, membershipId), eq(membership.status, "active"),
          eq(membership.accessVersion, target.accessVersion),
        )).run();
        if (!updated.changes) throw new ConflictException({ code: "MEMBER_ACCESS_STALE" });
        recordCommunityActivity(tx, {
          communityId, actorId: actor.id, subjectId: membershipId, kind: input.role === "admin" ? "admin-granted" : "admin-revoked",
        });
      }
      return { membershipId, displayName: target.displayName, role: input.role, status: "active", accessVersion };
    }, { behavior: "immediate" });
  }

  async remove(accountId: string, communityId: string, membershipId: string, input: RemoveMembership) {
    const storageKey = this.db.transaction((tx) => {
      const { membership: actor } = this.memberships.require(accountId, communityId, "removeMembers");
      const target = this.accessTarget(tx, communityId, membershipId);
      if (target.role === "owner" || (target.role === "admin" && actor.role !== "owner")) throw missingCommunity();
      if (target.accessVersion !== input.expectedAccessVersion) throw new ConflictException({ code: "MEMBER_ACCESS_STALE" });

      // Capture the display names before detaching the history key. Everything here rolls back together.
      recordCommunityActivity(tx, {
        communityId, actorId: actor.id, subjectId: membershipId, kind: "member-removed", reason: memberRemovalReasonLabels[input.reason],
      });
      const photo = this.photos.queueRemoval(tx, communityId, membershipId);
      tx.delete(memberReminder).where(and(
        eq(memberReminder.communityId, communityId), eq(memberReminder.membershipId, membershipId),
      )).run();
      this.lifecycle.removed(tx, { communityId, membershipId });
      clearSwitchingPrompt(tx, target.accountId, membershipId);
      tx.update(membership).set({
        accountId: null, displayName: "Former member", role: "member", status: "revoked", createdAt: new Date(0),
        accessVersion: target.accessVersion + 1, createOperationKey: null, createRequestFingerprint: null, lastActiveOn: null, showMemberSince: true,
        setupCompletedAt: null, setupSkippedSteps: null,
      }).where(and(eq(membership.communityId, communityId), eq(membership.id, membershipId))).run();
      return photo;
    }, { behavior: "immediate" });
    await Promise.all([storageKey ? this.photos.sweepRemoved(storageKey) : undefined, this.messagePhotos.sweep()]);
  }

  private accessTarget(db: Pick<Database, "select">, communityId: string, membershipId: string) {
    const target = db.select({
      membershipId: membership.id,
      displayName: membership.displayName,
      role: membership.role,
      status: membership.status,
      accessVersion: membership.accessVersion,
      accountId: membership.accountId,
    }).from(membership).where(and(
      eq(membership.communityId, communityId), eq(membership.id, membershipId),
    )).get();
    if (!target || target.status === "revoked" || target.accountId === null) throw missingCommunity();
    return { ...target, accountId: target.accountId };
  }
}
