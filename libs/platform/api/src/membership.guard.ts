import { adminPermissionsSchema, canAdminister, hasAdminPermission } from "#contracts/community";
import type { AdminPermission, AdminPermissions } from "#contracts/community";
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

const storedAdminPermissionsSchema = adminPermissionsSchema.extend({
  announcements: adminPermissionsSchema.shape.announcements.default(true),
  settings: adminPermissionsSchema.shape.settings.default(true),
  profileFields: adminPermissionsSchema.shape.profileFields.default(true),
  activityLog: adminPermissionsSchema.shape.activityLog.default(true),
  removeMembers: adminPermissionsSchema.shape.removeMembers.default(true),
  memberReminders: adminPermissionsSchema.shape.memberReminders.default(true),
  addMembers: adminPermissionsSchema.shape.addMembers.default(true),
});

export function storedAdminPermissions(row: { adminPermissions: string }): AdminPermissions {
  try {
    const stored = storedAdminPermissionsSchema.safeParse(JSON.parse(row.adminPermissions));
    if (stored.success) return stored.data;
  } catch {
    // A malformed value must not turn delegation on.
  }
  return { announcements: false, settings: false, profileFields: false, activityLog: false, removeMembers: false, memberReminders: false, addMembers: false };
}

type AccessLevel = "owner" | "admin" | AdminPermission;

function allowedAccess(access: { membership: typeof membership.$inferSelect; community: typeof community.$inferSelect }, level: AccessLevel) {
  const { role } = access.membership;
  if (level === "owner") return role === "owner";
  if (level === "admin") return canAdminister(role);
  return hasAdminPermission({ role, adminPermissions: storedAdminPermissions(access.community) }, level);
}

@Injectable()
export class MembershipGuard {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  require(accountId: string, communityId: string, level?: AccessLevel) {
    const access = this.activeMemberships(accountId, eq(community.id, communityId)).get();
    if (!access || (level && !allowedAccess(access, level))) throw missingCommunity();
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
