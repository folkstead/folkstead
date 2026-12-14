import { and, desc, eq, gt, inArray, lte, ne, or, sql } from "drizzle-orm";
import { union } from "drizzle-orm/sqlite-core";
import { activityPageSize, activityRetentionDays } from "#contracts/activity-log";
import type { ActivityPage, ActivitySearch } from "#contracts/activity-log";
import type { Database } from "./database.js";
import { comparableDisplayName } from "./display-names.js";
import { communityActivity, membership } from "./schema.js";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type ActivityKind = typeof communityActivity.$inferSelect.kind;

interface Activity {
  communityId: string;
  kind: Exclude<ActivityKind, "name-changed">;
  actorId: string;
  subjectId: string;
  reason?: string;
}

/** Call once alongside a committed action, in its mutation transaction and after checking its replay receipt.
 * For a permanent removal, call before deleting the membership so its community name can be captured.
 * Pass the reason chosen for the action itself. Report information and content stay in their own records.
 */
export function recordCommunityActivity(tx: Transaction, event: Activity, now = new Date()) {
  const people = tx.select({ id: membership.id, name: membership.displayName }).from(membership).where(and(
    eq(membership.communityId, event.communityId), inArray(membership.id, [event.actorId, event.subjectId]),
  )).all();
  const actor = people.find(({ id }) => id === event.actorId);
  const subject = people.find(({ id }) => id === event.subjectId);
  if (!actor || !subject) throw new Error("An activity participant is missing from its community.");
  tx.insert(communityActivity).values({
    ...event, actorName: actor.name, subjectName: subject.name, createdAt: now,
    id: sql`(SELECT coalesce(max(id), 0) + 1 FROM community_activity WHERE community_id = ${event.communityId})`,
  }).run();
}

const cutoffAt = (now: Date) => new Date(now.getTime() - activityRetentionDays * 86_400_000);

export function purgeCommunityActivity(db: Pick<Database, "delete">, now = new Date()) {
  return db.delete(communityActivity).where(lte(communityActivity.createdAt, cutoffAt(now))).run().changes;
}

/** Names are exact community display names, using the same comparison as name uniqueness. Looking up a membership by
 * a remembered name also finds its other activity within the window, as either the actor or the subject.
 */
export function searchCommunityActivity(db: Pick<Database, "select" | "$with" | "with">, communityId: string, input: ActivitySearch, now = new Date()): ActivityPage {
  const scope = and(eq(communityActivity.communityId, communityId), gt(communityActivity.createdAt, cutoffAt(now)));
  const name = comparableDisplayName(input.name ?? "");
  const matches = name ? db.$with("matching_members").as(union(
    db.select({ id: membership.id }).from(membership).where(and(
      eq(membership.communityId, communityId), ne(membership.status, "revoked"), sql`activity_name(${membership.displayName}) = ${name}`,
    )),
    db.select({ id: communityActivity.subjectId }).from(communityActivity).where(and(scope, or(
      sql`activity_name(${communityActivity.subjectName}) = ${name}`, sql`activity_name(${communityActivity.previousName}) = ${name}`,
    ))),
    db.select({ id: communityActivity.actorId }).from(communityActivity).where(and(scope, sql`activity_name(${communityActivity.actorName}) = ${name}`)),
  )) : undefined;
  const [beforeTime, beforeId] = input.before?.split(".").map(Number) ?? [];
  const before = beforeTime === undefined || beforeId === undefined ? undefined
    : sql`(${communityActivity.createdAt}, ${communityActivity.id}) < (${beforeTime}, ${beforeId})`;
  const query = matches ? db.with(matches) : db;
  const memberIds = matches ? db.select({ id: matches.id }).from(matches) : undefined;
  const rows = query.select({
    id: communityActivity.id, kind: communityActivity.kind, createdAt: communityActivity.createdAt,
    actorName: communityActivity.actorName, subjectName: communityActivity.subjectName,
    actorId: communityActivity.actorId, subjectId: communityActivity.subjectId,
    previousName: communityActivity.previousName, reason: communityActivity.reason,
  }).from(communityActivity).where(and(scope, before, memberIds && or(
    inArray(communityActivity.actorId, memberIds), inArray(communityActivity.subjectId, memberIds),
  ))).orderBy(desc(communityActivity.createdAt), desc(communityActivity.id)).limit(activityPageSize + 1).all();
  const last = rows[activityPageSize - 1];
  return {
    items: rows.slice(0, activityPageSize).map(({ id, createdAt, actorId, subjectId, ...entry }) => ({
      ...entry, id: String(id), createdAt: createdAt.toISOString(), self: actorId === subjectId,
    })),
    nextCursor: rows.length > activityPageSize && last ? `${last.createdAt.getTime()}.${last.id}` : null,
  };
}
