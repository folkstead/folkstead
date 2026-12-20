import type { Database, FeatureRow } from "#platform/api";
import type { membership } from "#platform/api/schema";
import type { AreaId } from "#contracts/areas";
import type { CommunityActivityItem, DashboardContribution, OverviewContribution } from "#communities/contracts";
import type { DynamicModule } from "@nestjs/common";
import { Module } from "@nestjs/common";

/** The read transaction core opens for one request; a source only reads from it. */
export type AreaTransaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
/** A member's membership row, as the member checks in the features load it, with the community's feature columns so a source checks its sub-features without a query. */
export type AreaMember = typeof membership.$inferSelect & { community: FeatureRow };

/** The token that provides every area's `AreaSource` to core as a `readonly AreaSource[]`. */
export const AREA_SOURCES = Symbol("area-sources");

/** What an area gives core for shared screens. Core checks the area's switch before calling, inside one read transaction; a source only reads. */
export interface AreaSource {
  area: AreaId;
  /** Home data for one member of a community where the area is on. JSON-serialisable. */
  home?(tx: AreaTransaction, viewer: AreaMember): unknown;
  /** Unread counts for memberships of communities where the area is on, keyed by membership id. Omit or use 0 for none. */
  unread?(tx: AreaTransaction, members: readonly AreaMember[]): ReadonlyMap<string, number>;
  /**
   * The area's sections of the Communities Dashboard. Core calls it once, inside its one read transaction, with the account's
   * active memberships in communities where the area is on, in the order core lists communities (name, then slug), and never
   * with an empty list. A section the area leaves out stays empty.
   */
  dashboard?(tx: AreaTransaction, members: readonly AreaMember[], sessionId: string): DashboardContribution;
  /**
   * What each membership's community has waiting besides unread, keyed by membership id, for Your Communities and the switcher.
   * Called like `dashboard`. Omit a membership with nothing.
   */
  overview?(tx: AreaTransaction, members: readonly AreaMember[]): ReadonlyMap<string, OverviewContribution>;
  /**
   * Home's Recent Activity from this area: up to `limit` items since `since`, newest first, that `viewer` may see. The source
   * checks its sub-features' switches, and leaves out members who are inactive or have a block with the viewer.
   */
  activity?(tx: AreaTransaction, viewer: AreaMember, since: Date, limit: number): CommunityActivityItem[];
}

const descending = (a: string, b: string) => a === b ? 0 : a < b ? 1 : -1;

/** The newest `limit` items. Items from the same moment are ordered by key, so every read gives the same list. */
export function newestActivity(items: readonly CommunityActivityItem[], limit: number): CommunityActivityItem[] {
  return [...items].sort((a, b) => descending(a.createdAt, b.createdAt) || descending(a.key, b.key)).slice(0, limit);
}

@Module({})
class QuietAreaSources {}

@Module({})
class AreaSourcesModule {}

/** The do-nothing default: no area contributes to Home, to unread totals, to the overview, or to the Communities Dashboard. For specs, and for apps with no area to register. */
export function quietAreaSources(): DynamicModule {
  return { module: QuietAreaSources, providers: [{ provide: AREA_SOURCES, useValue: [] }], exports: [AREA_SOURCES] };
}

/**
 * Provides `AREA_SOURCES` from the providers the given modules export. Each module must export the provider classes named
 * in `sources`, and the app passes the same module objects it already builds.
 */
export function areaSourcesFrom(modules: DynamicModule[], sources: readonly (new (...args: never[]) => AreaSource)[]): DynamicModule {
  return {
    module: AreaSourcesModule,
    imports: modules,
    providers: [{ provide: AREA_SOURCES, useFactory: (...found: AreaSource[]) => found, inject: [...sources] }],
    exports: [AREA_SOURCES],
  };
}
