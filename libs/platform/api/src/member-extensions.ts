import { Inject, Injectable, Module } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import { and, eq, inArray } from "drizzle-orm";
import { featureRecords } from "#contracts/features";
import type { FeatureId } from "#contracts/features";
import type { MemberBadge } from "#contracts/member-badges";
import type { Database } from "./database.js";
import { featureEnabled } from "./features.js";
import type { FeatureRow } from "./features.js";
import { activeCommunityMember } from "./membership.guard.js";
import { membership, user } from "./schema.js";

type Reader = Pick<Database, "select">;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/**
 * What Core asks about members and what features tell Core back (decisions 16, 18, 23 and 31). Each point is an interface with a
 * token and a do-nothing default; the app binds the implementers once with {@link memberExtensions}. Implementers are plain
 * objects that take the caller's database or transaction as an argument, so they need no injection.
 */

/** The token the app binds to Direct Messages' implementation of {@link MemberBlocks}. */
export const MEMBER_BLOCKS = Symbol("member-blocks");

export interface MemberBlocks {
  /** Members with a block in either direction with `memberId`, in this community. Asked whether or not the feature that records blocks is on. */
  blockedWith(db: Reader, communityId: string, memberId: string): Set<string>;
  /** Whether `blockerId` has personally blocked `blockedId` in this community. */
  blockedBy?(db: Reader, communityId: string, blockerId: string, blockedId: string): boolean;
  /** Sets or clears `blockerId`'s block on `blockedId` inside `tx`, even while Direct Messages is off. Returns true when state changed. */
  setBlocked?(tx: Transaction, pair: { communityId: string; blockerId: string; blockedId: string; blocked: boolean }): boolean;
}

/** The token for the list of {@link MemberBadgeSource}s. */
export const MEMBER_BADGES = Symbol("member-badges");

export interface MemberBadgeAsk {
  communityId: string;
  viewerId: string;
  subjectIds: string[];
  now: Date;
}

export interface MemberBadgeSource {
  /** The feature whose record declares `contributes.badge`. Core skips this source while that feature is off. */
  feature: FeatureId;
  /** Which subjects wear the badge now. One query for the whole batch. Subjects are already limited to members the viewer can see. */
  wearers(db: Reader, ask: MemberBadgeAsk): Set<string>;
}

/** The token for the list of {@link MemberLifecycleSource}s. */
export const MEMBER_LIFECYCLE = Symbol("member-lifecycle");

export interface MemberLifecycleSource {
  /** The feature whose data it looks after. Omitted by a part of core, which has no switch. */
  feature?: FeatureId;
  /** Each runs inside the caller's transaction (decision 30), whether or not the feature is on (decision 31). `joined` runs as the membership is made. */
  joined(tx: Transaction, member: { communityId: string; membershipId: string }): void;
  suspended(tx: Transaction, member: { communityId: string; membershipId: string }): void;
  left(tx: Transaction, member: { communityId: string; membershipId: string }): void;
  /** Remove personal state while keeping shared history and any remaining participant's access. */
  removed?(tx: Transaction, member: { communityId: string; membershipId: string }): void;
  /** Runs inside the block transaction when a new community-scoped block is inserted. */
  blocked?(tx: Transaction, pair: { communityId: string; blockerId: string; blockedId: string }): void;
  accountDeleted(tx: Transaction, accountId: string): void;
}

/** The token for the list of {@link MemberAccessStatusSource}s. */
export const MEMBER_ACCESS_STATUS = Symbol("member-access-status");

/**
 * The coarse facts owners and admins see about a member in Member Access. Anything finer stays with the feature that holds it:
 * the times themselves, zones, quiet hours, pauses, devices, notification categories, and other communities.
 */
export interface MemberAccessStatus {
  /** Whether the member's account has saved any usual times. */
  usualTimesSet: boolean;
  /** Whether this community can notify the member on a device. "unknown" while notifications are unavailable here. */
  notificationsStatus: "reachable" | "not-reachable" | "unknown";
}

export interface MemberAccessStatusAsk {
  community: FeatureRow & { id: string };
  /** The community's active and suspended memberships. */
  subjectIds: readonly string[];
  now: Date;
}

export interface MemberAccessStatusSource {
  /** What this source knows, by membership id, in one query for the whole community. Core keeps its default for whatever is left out. */
  statuses(db: Reader, ask: MemberAccessStatusAsk): ReadonlyMap<string, Partial<MemberAccessStatus>>;
}

/** Core's answer to "can this member see that member?": the subject is active in the community and has no block with the viewer. */
@Injectable()
export class MemberVisibility {
  constructor(@Inject(MEMBER_BLOCKS) private readonly blocks: MemberBlocks) {}

  /** The subjects the viewer may see. A member sees themself while active. */
  visibleIds(db: Reader, { communityId, viewerId, subjectIds }: { communityId: string; viewerId: string; subjectIds: readonly string[] }): Set<string> {
    if (subjectIds.length === 0) return new Set();
    const active = db.select({ id: membership.id }).from(membership)
      .innerJoin(user, eq(user.id, membership.accountId))
      .where(and(eq(membership.communityId, communityId), inArray(membership.id, [...subjectIds]), activeCommunityMember())).all();
    const visible = new Set(active.map(({ id }) => id));
    if (![...visible].some((id) => id !== viewerId)) return visible;
    for (const id of this.blocks.blockedWith(db, communityId, viewerId)) {
      if (id !== viewerId) visible.delete(id);
    }
    return visible;
  }
}

/** Composes the badges of every feature that is on, in one batch, as data Core draws. */
@Injectable()
export class MemberBadges {
  constructor(
    @Inject(MEMBER_BADGES) private readonly sources: readonly MemberBadgeSource[],
    @Inject(MemberVisibility) private readonly visibility: MemberVisibility,
  ) {}

  /** Each subject's badges, in feature record order. A subject with none is absent. With no badge feature on, no query runs. */
  for(
    db: Reader,
    community: FeatureRow & { id: string },
    { viewerId, subjectIds, now }: { viewerId: string; subjectIds: readonly string[]; now: Date },
  ): Map<string, MemberBadge[]> {
    const badges = new Map<string, MemberBadge[]>();
    const active = featureRecords.flatMap((record) => {
      const label = record.contributes.badge?.label;
      if (label === undefined || !featureEnabled(community, record.id)) return [];
      return this.sources.filter(({ feature }) => feature === record.id).map((source) => ({ source, badge: { feature: record.id, label } }));
    });
    if (active.length === 0 || subjectIds.length === 0) return badges;
    const visible = [...this.visibility.visibleIds(db, { communityId: community.id, viewerId, subjectIds })];
    if (visible.length === 0) return badges;
    for (const { source, badge } of active) {
      for (const id of source.wearers(db, { communityId: community.id, viewerId, subjectIds: visible, now })) {
        const mine = badges.get(id);
        if (mine) mine.push(badge);
        else badges.set(id, [badge]);
      }
    }
    return badges;
  }
}

/** Composes what every source says about the members in Member Access. Callers authorize the admin first. */
@Injectable()
export class MemberAccessStatuses {
  constructor(@Inject(MEMBER_ACCESS_STATUS) private readonly sources: readonly MemberAccessStatusSource[]) {}

  /** A status for every subject. */
  for(db: Reader, ask: MemberAccessStatusAsk): Map<string, MemberAccessStatus> {
    const known = this.sources.map((source) => source.statuses(db, ask));
    return new Map(ask.subjectIds.map((id) => [id, known.reduce<MemberAccessStatus>(
      (status, statuses) => ({ ...status, ...statuses.get(id) }), { usualTimesSet: false, notificationsStatus: "unknown" },
    )]));
  }
}

/** Calls every feature's lifecycle source, whether or not its feature is on (decision 31). */
@Injectable()
export class MemberLifecycle {
  constructor(@Inject(MEMBER_LIFECYCLE) private readonly sources: readonly MemberLifecycleSource[]) {}

  joined(tx: Transaction, member: { communityId: string; membershipId: string }): void {
    for (const source of this.sources) source.joined(tx, member);
  }

  suspended(tx: Transaction, member: { communityId: string; membershipId: string }): void {
    for (const source of this.sources) source.suspended(tx, member);
  }

  left(tx: Transaction, member: { communityId: string; membershipId: string }): void {
    for (const source of this.sources) source.left(tx, member);
  }

  removed(tx: Transaction, member: { communityId: string; membershipId: string }): void {
    for (const source of this.sources) source.removed?.(tx, member);
  }

  blocked(tx: Transaction, pair: { communityId: string; blockerId: string; blockedId: string }): void {
    for (const source of this.sources) source.blocked?.(tx, pair);
  }

  accountDeleted(tx: Transaction, accountId: string): void {
    for (const source of this.sources) source.accountDeleted(tx, accountId);
  }
}

interface MemberExtensionOptions {
  blocks?: MemberBlocks;
  badges?: readonly MemberBadgeSource[];
  accessStatus?: readonly MemberAccessStatusSource[];
  lifecycle?: readonly MemberLifecycleSource[];
}

const noBlocks: MemberBlocks = { blockedWith: () => new Set() };

@Module({})
class MemberExtensionsModule {}

/** Binds the implementers once for the app. Called with nothing it is the do-nothing default that feature specs use. */
export function memberExtensions({ blocks = noBlocks, badges = [], accessStatus = [], lifecycle = [] }: MemberExtensionOptions = {}): DynamicModule {
  return {
    module: MemberExtensionsModule,
    providers: [
      { provide: MEMBER_BLOCKS, useValue: blocks },
      { provide: MEMBER_BADGES, useValue: badges },
      { provide: MEMBER_ACCESS_STATUS, useValue: accessStatus },
      { provide: MEMBER_LIFECYCLE, useValue: lifecycle },
      MemberVisibility,
      MemberBadges,
      MemberAccessStatuses,
      MemberLifecycle,
    ],
    exports: [MEMBER_BLOCKS, MemberVisibility, MemberBadges, MemberAccessStatuses, MemberLifecycle],
  };
}
