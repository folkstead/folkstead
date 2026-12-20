import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, count, eq, ne } from "drizzle-orm";
import { parseProjectedMeetupDate } from "#contracts/meetup";
import type { ChatShareable, ChatShareViewer } from "#messaging/api";
import { activeCommunityAccount, activeCommunityMember, featureEnabled, MEMBER_BLOCKS, requireFeature } from "#platform/api";
import type { MemberBlocks } from "#platform/api";
import { membership, user } from "#platform/api/schema";
import { canReplyToMeetup } from "./meetup-reply-eligibility.js";
import { savedMeetupSeriesDate, useMeetupSeriesDate } from "./meetup-series-dates.js";
import { meetup, meetupRsvp } from "./schema.js";

type Reading = Parameters<ChatShareable<"meetup">["shared"]>[0];
type Writing = Parameters<ChatShareable<"meetup">["requireShareable"]>[0];

/** A Meetup shared into Chat. Both calls check the Meetups switch, and read only this community's Meetups. */
@Injectable()
export class MeetupsShareable implements ChatShareable<"meetup"> {
  readonly kind = "meetup";
  constructor(@Inject(MEMBER_BLOCKS) private readonly blocks: MemberBlocks) {}

  requireShareable(tx: Writing, { community }: ChatShareViewer, meetupId: string) {
    requireFeature(community, "meetups");
    const target = parseProjectedMeetupDate(meetupId);
    if (target) {
      const saved = savedMeetupSeriesDate(tx, community.id, target);
      return useMeetupSeriesDate(tx, community.id, target, new Date(), saved).id;
    }
    if (!this.row(tx, community.id, meetupId)) throw new NotFoundException({ code: "MEETUP_NOT_FOUND" });
    return meetupId;
  }

  shared(db: Reading, { accountId, community }: ChatShareViewer, meetupId: string) {
    if (!featureEnabled(community, "meetups")) return null;
    const row = this.row(db, community.id, meetupId);
    const viewer = db.select({ id: membership.id }).from(membership).innerJoin(user, eq(user.id, membership.accountId))
      .where(and(eq(membership.communityId, community.id), activeCommunityAccount(accountId))).get();
    if (!row || !viewer) return null;
    const blocked = this.blocks.blockedWith(db, community.id, viewer.id);
    if (blocked.has(row.organizerId)) return null;
    const viewerIsOrganizer = viewer.id === row.organizerId;
    const scope = and(eq(meetupRsvp.communityId, community.id), eq(meetupRsvp.meetupId, row.id), eq(meetupRsvp.proposalRevision, row.proposalRevision));
    const own = !viewerIsOrganizer || row.seriesId !== null
      ? db.select({ answer: meetupRsvp.answer, version: meetupRsvp.version }).from(meetupRsvp).where(and(scope, eq(meetupRsvp.memberId, viewer.id))).get()
      : undefined;
    const going = db.select({ total: count() }).from(meetupRsvp)
      .innerJoin(membership, and(eq(membership.communityId, meetupRsvp.communityId), eq(membership.id, meetupRsvp.memberId)))
      .innerJoin(user, eq(user.id, membership.accountId)).where(and(scope, eq(meetupRsvp.answer, "yes"), activeCommunityMember(),
        row.seriesId === null ? ne(membership.id, row.organizerId) : undefined)).get()?.total ?? 0;
    return {
      id: row.id, title: row.title, startAt: row.startAt.toISOString(), durationMinutes: row.durationMinutes,
      mode: row.mode, status: row.status, planningZone: row.planningZone, version: row.version,
      viewerReply: {
        ownAnswer: own?.answer ?? null, replyVersion: own?.version ?? 0, proposalRevision: row.proposalRevision,
        canRsvp: canReplyToMeetup(row, viewer.id, new Date()), viewerIsOrganizer, going,
      },
    };
  }

  private row(db: Reading, communityId: string, meetupId: string) {
    return db.select().from(meetup).where(and(eq(meetup.communityId, communityId), eq(meetup.id, meetupId))).get();
  }
}
