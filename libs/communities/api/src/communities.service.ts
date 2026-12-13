import { createHash, randomUUID } from "node:crypto";
import { ConflictException, Inject, Injectable } from "@nestjs/common";
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import type {
  ChatHistorySetting, ChatNoticesSetting, ChatPhotosMode, ChatPhotosSetting, Community, CommunityDetails, CreateCommunity, DirectMessagePhotosSetting, DirectMessagesSetting,
  UpdateChatHistory, UpdateChatNotices, UpdateChatPhotos, UpdateCommunityAppearance, UpdateCommunityDetails, UpdateCommunityTimeZone,
  UpdateDirectMessagePhotos, UpdateDirectMessages,
} from "#contracts/community";
import type { Database } from "#platform/api";
import { featureChoice, featureIds, featureIdSchema, featureLock } from "#contracts/features";
import { communityTabs, movableAreaIds } from "#contracts/areas";
import type { UpdateNavigation } from "#contracts/areas";
import type { FeatureSetting, FeatureSettings, UpdateFeature } from "#contracts/features";
import { communityLogoVersion } from "./logo.service.js";
import { communityFeatureAccess, communityFeatures, DATABASE, MembershipGuard, missingCommunity, storedFeatureSwitches, storedTabOrder } from "#platform/api";
import { community, membership } from "#platform/api/schema";

function project(row: { community: typeof community.$inferSelect; membership: typeof membership.$inferSelect; logo?: { storageKey: string } | null }): Community {
  const { id, slug, name, purpose, guidelines, theme, timeZone } = row.community;
  const logoVersion = row.logo ? communityLogoVersion(row.logo.storageKey) : undefined;
  return { id, slug, name, purpose, guidelines, theme, timeZone, hasLogo: Boolean(row.logo), logoVersion, features: communityFeatures(row.community), tabOrder: storedTabOrder(row.community), membership: { displayName: row.membership.displayName, role: row.membership.role } };
}

function sameDetails(left: CommunityDetails, right: CommunityDetails) {
  return left.name === right.name && left.purpose === right.purpose && left.guidelines === right.guidelines;
}

function settingsConflict() {
  return new ConflictException({ code: "COMMUNITY_SETTINGS_CONFLICT" });
}

// The zone describes the creator's device, not the request, so a retry from another zone still matches.
function createFingerprint({ name, purpose, guidelines, theme, displayName }: CreateCommunity) {
  return createHash("sha256").update(JSON.stringify([name, purpose, guidelines, theme, displayName])).digest("hex");
}

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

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
      return project({ community: created, membership: owner });
    }, { behavior: "immediate" });
  }

  list(accountId: string): Community[] {
    return this.memberships.list(accountId).map(project);
  }

  summary(accountId: string, slug: string): Community {
    return project(this.memberships.requireBySlug(accountId, slug));
  }

  updateDetails(accountId: string, id: string, { expected, ...details }: UpdateCommunityDetails): Community {
    return this.db.transaction((tx) => {
      const access = this.memberships.require(accountId, id, "owner");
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

  directMessages(accountId: string, id: string): DirectMessagesSetting {
    return { directMessages: this.memberships.require(accountId, id, "owner").community.directMessages };
  }

  // Off stops new conversations, messages, edits, and reactions; existing conversations stay readable.
  updateDirectMessages(accountId: string, id: string, { directMessages, expectedDirectMessages }: UpdateDirectMessages): DirectMessagesSetting {
    return this.db.transaction((tx) => {
      const current = this.memberships.require(accountId, id, "owner").community.directMessages;
      if (current === directMessages) return { directMessages };
      if (current !== expectedDirectMessages) throw settingsConflict();
      return { directMessages: tx.update(community).set({ directMessages }).where(eq(community.id, id)).returning().get().directMessages };
    }, { behavior: "immediate" });
  }

  chatPhotos(accountId: string, id: string): ChatPhotosSetting {
    return { chatPhotos: this.memberships.require(accountId, id, "owner").community.chatPhotos };
  }

  // Off stops new photos in Community Chat; photos already sent stay visible.
  updateChatPhotos(accountId: string, id: string, { chatPhotos, expectedChatPhotos }: UpdateChatPhotos): ChatPhotosSetting {
    return { chatPhotos: this.switchPhotos(accountId, id, "chatPhotos", chatPhotos, expectedChatPhotos) };
  }

  directMessagePhotos(accountId: string, id: string): DirectMessagePhotosSetting {
    return { directMessagePhotos: this.memberships.require(accountId, id, "owner").community.directMessagePhotos };
  }

  // Off stops new photos in direct messages; photos already sent stay visible.
  updateDirectMessagePhotos(accountId: string, id: string, { directMessagePhotos, expectedDirectMessagePhotos }: UpdateDirectMessagePhotos): DirectMessagePhotosSetting {
    return { directMessagePhotos: this.switchPhotos(accountId, id, "directMessagePhotos", directMessagePhotos, expectedDirectMessagePhotos) };
  }

  // The owner's On or Off for new photos in one place, changed only from the value the owner was looking at.
  private switchPhotos(accountId: string, id: string, column: "chatPhotos" | "directMessagePhotos", mode: ChatPhotosMode, expected: ChatPhotosMode) {
    return this.db.transaction((tx) => {
      const current = this.memberships.require(accountId, id, "owner").community[column];
      if (current === mode) return mode;
      if (current !== expected) throw settingsConflict();
      return tx.update(community).set({ [column]: mode }).where(eq(community.id, id)).returning().get()[column];
    }, { behavior: "immediate" });
  }

  features(accountId: string, id: string): FeatureSettings {
    const { community: current } = this.memberships.require(accountId, id, "owner");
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
  updateFeature(accountId: string, id: string, featureId: string, { mode, expectedMode }: UpdateFeature): FeatureSetting {
    return this.db.transaction((tx) => {
      const { community: current } = this.memberships.require(accountId, id, "owner");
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
      const access = this.memberships.require(accountId, id, "owner");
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
      const access = this.memberships.require(accountId, id, "owner");
      if (access.community.theme === theme) return project(access);
      if (access.community.theme !== expectedTheme) throw settingsConflict();
      preserveLegacyCreateRequest(tx, access.community);
      const updated = tx.update(community).set({ theme }).where(eq(community.id, id)).returning().get();
      return project({ ...access, community: updated });
    }, { behavior: "immediate" });
  }

  updateTimeZone(accountId: string, id: string, { timeZone, expectedTimeZone }: UpdateCommunityTimeZone): Community {
    return this.db.transaction((tx) => {
      const access = this.memberships.require(accountId, id, "owner");
      if (access.community.timeZone === timeZone) return project(access);
      if (access.community.timeZone !== expectedTimeZone) throw settingsConflict();
      const updated = tx.update(community).set({ timeZone }).where(eq(community.id, id)).returning().get();
      return project({ ...access, community: updated });
    }, { behavior: "immediate" });
  }

  chatNotices(accountId: string, id: string): ChatNoticesSetting {
    const { joinNotices, attendanceNotices } = this.memberships.require(accountId, id, "owner").community;
    return { joinNotices, attendanceNotices };
  }

  // Off stops new notices only; notices already posted stay.
  updateChatNotices(accountId: string, id: string, { joinNotices, attendanceNotices, expected }: UpdateChatNotices): ChatNoticesSetting {
    return this.db.transaction((tx) => {
      const current = this.memberships.require(accountId, id, "owner").community;
      if (current.joinNotices === joinNotices && current.attendanceNotices === attendanceNotices) return { joinNotices, attendanceNotices };
      if (current.joinNotices !== expected.joinNotices || current.attendanceNotices !== expected.attendanceNotices) throw settingsConflict();
      const updated = tx.update(community).set({ joinNotices, attendanceNotices }).where(eq(community.id, id)).returning().get();
      return { joinNotices: updated.joinNotices, attendanceNotices: updated.attendanceNotices };
    }, { behavior: "immediate" });
  }
}
