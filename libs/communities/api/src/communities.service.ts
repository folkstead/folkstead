import { createHash, randomUUID } from "node:crypto";
import { ConflictException, ForbiddenException, Inject, Injectable, Optional } from "@nestjs/common";
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import type {
  ChatHistorySetting, Community, CommunityDetails, CommunityView, CreateCommunity, UpdateChatHistory, UpdateCommunityAppearance, UpdateCommunityDetails, UpdateCommunityTimeZone, UpdateAdminPermission, AdminPermissions,
} from "#contracts/community";
import type { Database } from "#platform/api";
import { featureChoice, featureIds, featureIdSchema, featureLock, ownerOnlyFeature } from "#contracts/features";
import { communityTabs, movableAreaIds } from "#contracts/areas";
import type { UpdateNavigation } from "#contracts/areas";
import type { FeatureSetting, FeatureSettings, UpdateFeature } from "#contracts/features";
import { communityLogoVersion } from "./logo.service.js";
import { clearSwitchingPrompt, communityActivityClaim, communityFeatureAccess, communityFeatures, DATABASE, findActivePlatformAccount, hasSwitchingPrompt, MembershipGuard, missingCommunity, recordCommunityActivity, recordSwitchingPrompt, ScheduledPosts, storedAdminPermissions, storedFeatureSwitches, storedTabOrder } from "#platform/api";
import { community, membership } from "#platform/api/schema";
import type { CommunityEmailPolicy } from "#platform/api/schema";
import type { UpdateDisplayName } from "#contracts/community";
import { assertDisplayNameAvailable } from "./display-names.js";

function project(row: { community: typeof community.$inferSelect; membership: typeof membership.$inferSelect; logo?: { storageKey: string } | null }): Community {
  const { id, slug, name, purpose, guidelines, theme, timeZone, emailPolicy } = row.community;
  const logoVersion = row.logo ? communityLogoVersion(row.logo.storageKey) : undefined;
  const { displayName, role } = row.membership;
  return {
    id, slug, name, purpose, guidelines, theme, timeZone, emailPolicy, hasLogo: Boolean(row.logo), logoVersion,
    features: communityFeatures(row.community), tabOrder: storedTabOrder(row.community),
    membership: { displayName, role, ...(role === "admin" ? { adminPermissions: storedAdminPermissions(row.community) } : {}) },
  };
}

function sameDetails(left: CommunityDetails, right: CommunityDetails) {
  return left.name === right.name && left.purpose === right.purpose && left.guidelines === right.guidelines;
}

function settingsConflict() {
  return new ConflictException({ code: "COMMUNITY_SETTINGS_CONFLICT" });
}

function requireVerifiedEmail(db: Pick<Database, "select">, accountId: string) {
  if (findActivePlatformAccount(db, accountId)?.email == null) {
    throw new ForbiddenException({ code: "VERIFIED_EMAIL_REQUIRED" });
  }
}

// The zone describes the creator's device, not the request, so a retry from another zone still matches.
function createFingerprint({ name, purpose, guidelines, theme, displayName }: CreateCommunity) {
  return createHash("sha256").update(JSON.stringify([name, purpose, guidelines, theme, displayName])).digest("hex");
}

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

export const COMMUNITY_CREATED_HOOKS = Symbol("community-created-hooks");
export type CommunityCreatedHook = (tx: Transaction, communityId: string) => void;

function preserveLegacyCreateRequest(tx: Transaction, current: typeof community.$inferSelect) {
  // Existing operation keys still refer to the settings before the first edit.
  const creator = tx.select({ id: membership.id, displayName: membership.displayName }).from(membership).where(and(
    eq(membership.communityId, current.id), isNotNull(membership.createOperationKey), isNull(membership.createRequestFingerprint),
  )).get();
  if (creator) {
    tx.update(membership).set({ createRequestFingerprint: createFingerprint({ ...current, displayName: creator.displayName }) })
      .where(eq(membership.id, creator.id)).run();
  }
}

@Injectable()
export class CommunitiesService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(MembershipGuard) private readonly memberships: MembershipGuard,
    @Inject(ScheduledPosts) private readonly scheduled: ScheduledPosts,
    @Optional() @Inject(COMMUNITY_CREATED_HOOKS) private readonly onCreated: readonly CommunityCreatedHook[] = [],
  ) {}

  create(accountId: string, operationKey: string, input: CreateCommunity): Community {
    const id = randomUUID();
    const fingerprint = createFingerprint(input);
    const base = input.name.normalize("NFKD").replace(/\p{Mark}/gu, "").toLowerCase()
      .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "community";
    const createdAt = new Date();
    const values = {
      id,
      slug: base,
      name: input.name,
      purpose: input.purpose,
      guidelines: input.guidelines,
      theme: input.theme,
      timeZone: input.timeZone ?? "UTC",
      createdAt,
    };

    return this.db.transaction((tx) => {
      const original = tx.select({ communityId: membership.communityId, fingerprint: membership.createRequestFingerprint }).from(membership).where(and(
        eq(membership.accountId, accountId), eq(membership.createOperationKey, operationKey),
      )).get();
      if (original) {
        const result = project(this.memberships.require(accountId, original.communityId, "owner"));
        if ((original.fingerprint ?? createFingerprint({ ...result, displayName: result.membership.displayName })) !== fingerprint) {
          throw new ConflictException({ code: "CREATE_OPERATION_CONFLICT" });
        }
        return result;
      }
      requireVerifiedEmail(tx, accountId);
      const created = tx.insert(community).values(values)
        .onConflictDoNothing({ target: community.slug }).returning().get()
        ?? tx.insert(community).values({ ...values, slug: base + "-" + id }).returning().get();
      const owner = tx.insert(membership).values({
        id: randomUUID(),
        communityId: created.id,
        accountId,
        createOperationKey: operationKey,
        createRequestFingerprint: fingerprint,
        displayName: input.displayName,
        role: "owner",
        createdAt,
      }).returning().get();
      recordSwitchingPrompt(tx, accountId, owner.id);
      recordCommunityActivity(tx, { communityId: created.id, kind: "member-joined", actorId: owner.id, subjectId: owner.id }, createdAt);
      for (const hook of this.onCreated) hook(tx, created.id);
      return project({ community: created, membership: owner });
    }, { behavior: "immediate" });
  }

  list(accountId: string): Community[] {
    return this.memberships.list(accountId).map(project);
  }

  updateDisplayName(accountId: string, communityId: string, { displayName, expectedDisplayName }: UpdateDisplayName) {
    return this.db.transaction((tx) => {
      const { community: current, membership: member } = this.memberships.require(accountId, communityId);
      if (member.displayName === displayName) return { displayName };
      if (member.displayName !== expectedDisplayName) {
        throw new ConflictException({ code: "DISPLAY_NAME_CHANGED" });
      }
      assertDisplayNameAvailable(tx, communityId, displayName, { membershipId: member.id, displayName: member.displayName });
      if (member.createOperationKey && !member.createRequestFingerprint) preserveLegacyCreateRequest(tx, current);
      tx.update(membership).set({ displayName }).where(eq(membership.id, member.id)).run();
      return { displayName };
    }, { behavior: "immediate" });
  }

  claimSwitchingPrompt(accountId: string, communityId: string) {
    return this.db.transaction((tx) => {
      const { membership: member } = this.memberships.require(accountId, communityId);
      return { show: clearSwitchingPrompt(tx, accountId, member.id) };
    }, { behavior: "immediate" });
  }

  summary(accountId: string, slug: string): Community {
    return project(this.memberships.requireBySlug(accountId, slug));
  }

  view(account: { id: string; sessionId: string }, slug: string): CommunityView {
    const access = this.memberships.requireBySlug(account.id, slug);
    return {
      ...project(access),
      activityClaim: communityActivityClaim(account.sessionId, access.membership.id),
      ...(hasSwitchingPrompt(this.db, account.id, access.membership.id) ? { switchingPromptPending: true } : {}),
    };
  }

  emailPolicy(accountId: string, id: string) {
    return this.memberships.require(accountId, id, "owner").community.emailPolicy;
  }

  updateEmailPolicy(accountId: string, id: string, emailPolicy: CommunityEmailPolicy, expectedPolicy: CommunityEmailPolicy) {
    return this.db.transaction((tx) => {
      const access = this.memberships.require(accountId, id, "owner");
      if (emailPolicy === "verified-email-required") requireVerifiedEmail(tx, accountId);
      if (access.community.emailPolicy === emailPolicy) return emailPolicy;
      if (access.community.emailPolicy !== expectedPolicy) throw settingsConflict();
      tx.update(community).set({ emailPolicy }).where(eq(community.id, id)).run();
      return emailPolicy;
    }, { behavior: "immediate" });
  }

  adminPermissions(accountId: string, id: string): AdminPermissions {
    return storedAdminPermissions(this.memberships.require(accountId, id, "owner").community);
  }

  updateAdminPermission(accountId: string, id: string, { permission, allowed, expectedAllowed }: UpdateAdminPermission): AdminPermissions {
    return this.db.transaction((tx) => {
      const { community: current } = this.memberships.require(accountId, id, "owner");
      const permissions = storedAdminPermissions(current);
      if (permissions[permission] === allowed) return permissions;
      if (permissions[permission] !== expectedAllowed) throw settingsConflict();
      const next = { ...permissions, [permission]: allowed };
      const updated = tx.update(community).set({ adminPermissions: JSON.stringify(next) })
        .where(and(eq(community.id, id), eq(community.adminPermissions, current.adminPermissions))).returning({ id: community.id }).get();
      if (!updated) throw settingsConflict();
      return next;
    }, { behavior: "immediate" });
  }

  updateDetails(accountId: string, id: string, { expected, ...details }: UpdateCommunityDetails): Community {
    return this.db.transaction((tx) => {
      const access = this.memberships.require(accountId, id, "settings");
      if (sameDetails(access.community, details)) return project(access);
      if (!sameDetails(access.community, expected)) throw settingsConflict();
      preserveLegacyCreateRequest(tx, access.community);
      const updated = tx.update(community).set(details).where(eq(community.id, id)).returning().get();
      return project({ ...access, community: updated });
    }, { behavior: "immediate" });
  }

  chatHistory(accountId: string, id: string): ChatHistorySetting {
    return { chatHistory: this.memberships.require(accountId, id, "owner").community.chatHistory };
  }

  updateChatHistory(accountId: string, id: string, { chatHistory, expectedChatHistory }: UpdateChatHistory): ChatHistorySetting {
    return this.db.transaction((tx) => {
      const current = this.memberships.require(accountId, id, "owner").community.chatHistory;
      if (current === chatHistory) return { chatHistory };
      if (current !== expectedChatHistory) throw settingsConflict();
      return { chatHistory: tx.update(community).set({ chatHistory }).where(eq(community.id, id)).returning().get().chatHistory };
    }, { behavior: "immediate" });
  }

  features(accountId: string, id: string): FeatureSettings {
    const { community: current } = this.memberships.require(accountId, id, "settings");
    const switches = storedFeatureSwitches(current);
    const access = communityFeatureAccess(current);
    return {
      features: featureIds.map((feature) => {
        const locked = featureLock(feature, access);
        return { id: feature, mode: featureChoice(switches, feature), ...(locked ? { locked } : {}) };
      }),
    };
  }

  // The owner's own choice, whatever a parent feature does to what members see; a sub-feature can be switched while its parent is off.
  // A saved change re-arms the scheduled-post timer, so turning Celebrations on takes effect without waiting.
  updateFeature(accountId: string, id: string, featureId: string, input: UpdateFeature): FeatureSetting {
    const setting = this.saveFeature(accountId, id, featureId, input);
    this.scheduled.arm();
    return setting;
  }

  private saveFeature(accountId: string, id: string, featureId: string, { mode, expectedMode }: UpdateFeature): FeatureSetting {
    return this.db.transaction((tx) => {
      const { community: current } = this.memberships.require(accountId, id, ownerOnlyFeature(featureId) ? "owner" : "settings");
      const feature = featureIdSchema.safeParse(featureId);
      if (!feature.success) throw missingCommunity();
      // Staff hold this feature back: the owner cannot change it at all, and the stored choice stays as it was.
      if (featureLock(feature.data, communityFeatureAccess(current))) throw settingsConflict();
      const switches = storedFeatureSwitches(current);
      const choice = featureChoice(switches, feature.data);
      if (choice === mode) return { id: feature.data, mode };
      if (choice !== expectedMode) throw settingsConflict();
      const next = { ...switches, [feature.data]: mode };
      const text = JSON.stringify(Object.fromEntries(featureIds.flatMap((known) => { const value = next[known]; return value ? [[known, value]] : []; })));
      // Conditional on the text just read, so a competing write is caught without relying on one writer at a time.
      const updated = tx.update(community).set({ featureSwitches: text })
        .where(and(eq(community.id, id), eq(community.featureSwitches, current.featureSwitches))).returning({ id: community.id }).get();
      if (!updated) throw settingsConflict();
      return { id: feature.data, mode };
    }, { behavior: "immediate" });
  }

  // The tabs the owner sees now, minus the pinned ones: what Navigation arranges.
  private shownOrder(current: typeof community.$inferSelect): string[] {
    const tabs = communityTabs({ features: communityFeatures(current), tabOrder: storedTabOrder(current), membership: { role: "owner" } });
    return tabs.map(({ area }) => area).filter((area) => movableAreaIds.includes(area));
  }

  updateNavigation(accountId: string, id: string, { order, expectedOrder }: UpdateNavigation): Community {
    return this.db.transaction((tx) => {
      const access = this.memberships.require(accountId, id, "settings");
      const shown = this.shownOrder(access.community);
      const same = (left: readonly string[], right: readonly string[]) => left.length === right.length && left.every((area, index) => area === right[index]);
      if (same(order, shown)) return project(access);
      if (!same(expectedOrder, shown)) throw settingsConflict();
      // Conditional on the text just read, so a competing write is caught without relying on one writer at a time.
      const updated = tx.update(community).set({ tabOrder: JSON.stringify(order) })
        .where(and(eq(community.id, id), eq(community.tabOrder, access.community.tabOrder))).returning().get();
      if (!updated) throw settingsConflict();
      return project({ ...access, community: updated });
    }, { behavior: "immediate" });
  }

  updateAppearance(accountId: string, id: string, { theme, expectedTheme }: UpdateCommunityAppearance): Community {
    return this.db.transaction((tx) => {
      const access = this.memberships.require(accountId, id, "settings");
      if (access.community.theme === theme) return project(access);
      if (access.community.theme !== expectedTheme) throw settingsConflict();
      preserveLegacyCreateRequest(tx, access.community);
      const updated = tx.update(community).set({ theme }).where(eq(community.id, id)).returning().get();
      return project({ ...access, community: updated });
    }, { behavior: "immediate" });
  }

  updateTimeZone(accountId: string, id: string, { timeZone, expectedTimeZone }: UpdateCommunityTimeZone): Community {
    const updated = this.db.transaction((tx) => {
      const access = this.memberships.require(accountId, id, "settings");
      if (access.community.timeZone === timeZone) return project(access);
      if (access.community.timeZone !== expectedTimeZone) throw settingsConflict();
      const updated = tx.update(community).set({ timeZone }).where(eq(community.id, id)).returning().get();
      return project({ ...access, community: updated });
    }, { behavior: "immediate" });
    this.scheduled.arm();
    return updated;
  }
}
