import { and, count, eq, inArray, min, notInArray, or } from "drizzle-orm";
import type { AreaMember, AreaTransaction } from "#communities/api";
import type { OverviewContribution } from "#communities/contracts";
import type { MemberBlocks } from "#platform/api";
import { membership } from "#platform/api/schema";
import { currentReply, seriesRepresentative, upcomingConfirmed, upcomingNeedsReply } from "./meetups.service.js";
import { meetup, meetupRsvp } from "./schema.js";

/**
 * How many Meetups wait for each member's reply, and when their community's next confirmed one starts, by membership id. It
 * counts what the Communities Dashboard lists: a series once, and no organizer who has a block with the member.
 */
export function meetupsOverview(tx: AreaTransaction, members: readonly AreaMember[], blocks: MemberBlocks): ReadonlyMap<string, OverviewContribution> {
  const now = new Date();
  // An organizer is a membership of one community, so a block in one community never reaches another.
  const blocked = members.flatMap(({ id, communityId }) => [...blocks.blockedWith(tx, communityId, id)]);
  const rows = tx.select({ memberId: membership.id, status: meetup.status, total: count(), next: min(meetup.startAt) }).from(membership)
    .innerJoin(meetup, eq(meetup.communityId, membership.communityId))
    .leftJoin(meetupRsvp, currentReply(membership.id))
    .where(and(
      inArray(membership.id, members.map(({ id }) => id)), blocked.length > 0 ? notInArray(meetup.organizerId, blocked) : undefined,
      seriesRepresentative(tx, now.getTime()), or(upcomingConfirmed(now), upcomingNeedsReply(now, membership.id)),
    ))
    .groupBy(membership.id, meetup.status).all();
  const found = new Map<string, OverviewContribution>();
  for (const { memberId, status, total, next } of rows) {
    found.set(memberId, { ...found.get(memberId), ...(status === "proposed" ? { needsReply: total } : { nextStartAt: next?.toISOString() ?? null }) });
  }
  return found;
}
