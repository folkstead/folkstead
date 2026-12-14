import { notFound } from "@tanstack/react-router";
import type { AnyRoute } from "@tanstack/react-router";
import type { RouterCore } from "@tanstack/router-core";
import type { Community } from "@folkstead/contracts/community";
import { ApiError } from "./api";
import type { AccountSession } from "./api";

/**
 * What a feature's routes need from the parent route that `router.tsx` passes in. Features never import the
 * router: its root route renders the Shell, which reads the parent routes, so they stay together there. The
 * id and full path are literal so child routes keep their typed paths and links.
 */
export type ParentRoute<TId extends string, TFullPath extends string, TContext, TParams> = Omit<AnyRoute, "id" | "fullPath" | "types"> & {
  id: TId;
  fullPath: TFullPath;
  types: Omit<AnyRoute["types"], "id" | "fullPath" | "allContext" | "allParams" | "fullSearchSchema" | "fullSearchSchemaInput"> & {
    id: TId;
    fullPath: TFullPath;
    allContext: TContext;
    allParams: TParams;
    fullSearchSchema: Record<never, never>;
    fullSearchSchemaInput: Record<never, never>;
  };
};

interface CommunityContext { session: AccountSession; community: Community }

/** The `/c/$slug` route: a signed-in member inside one community. */
export type CommunityParent = ParentRoute<"/secure/c/$slug", "/c/$slug", CommunityContext, { slug: string }>;
/** The `/c/$slug/admin` route, open only to the community's owner. */
export type CommunityAdminParent = ParentRoute<"/secure/c/$slug/admin", "/c/$slug/admin", CommunityContext, { slug: string }>;

/** A missing resource shows the unavailable page; any other failure shows the route's error. */
export function routeResourceError(error: unknown): never {
  if (error instanceof ApiError && error.status === 404) notFound({ throw: true });
  throw error;
}

export function requireCommunityOwner(current: Community) {
  if (current.membership.role !== "owner") notFound({ throw: true });
}

export function idSearch(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

export function chatSearch(search: Record<string, unknown>): { message?: string } {
  return idSearch(search.message) ? { message: search.message } : {};
}

export function chatSearchQuery(search: Record<string, unknown>): { q?: string; cursor?: string } {
  const q = typeof search.q === "string" ? search.q.trim() : "";
  return q.length >= 1 && q.length <= 200
    ? { q, ...(typeof search.cursor === "string" && search.cursor.length <= 2_000 ? { cursor: search.cursor } : {}) }
    : {};
}

/** The signed-in route that holds account pages and the community list. It has no path of its own. */
export type SecureParent = ParentRoute<"/secure", "/", { session: AccountSession }, Record<never, never>>;

/**
 * Types a library route's hooks. They resolve against the app's registered router, which a library cannot see, so
 * without this they return `any`. A router of the route alone resolves them against the route's own loader, context,
 * params, and search, which it inherits from the parent route it was given:
 * `route.useLoaderData<OwnRouter<typeof route>>()`. An explicit type argument stops `select` from being inferred, so
 * read fields from the result: `route.useRouteContext<OwnRouter<typeof route>>().community`. Lint requires the type
 * argument on route hooks in libraries.
 */
export type OwnRouter<TRoute extends AnyRoute> = RouterCore<TRoute, "never", boolean>;
