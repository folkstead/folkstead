import { Inject, Injectable } from "@nestjs/common";
import { and, desc, eq, gt, gte, isNotNull, isNull, lt, ne, notExists, notInArray, or } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import { newestActivity } from "#communities/api";
import type { AreaMember, AreaTransaction } from "#communities/api";
import type { CommunityActivityItem } from "#communities/contracts";
import { quickInviteWindowMs } from "#contracts/quick-invite";
import { activeCommunityMember, featureEnabled, MEMBER_BLOCKS, MemberVisibility } from "#platform/api";
import type { MemberBlocks } from "#platform/api";
import { membership, user } from "#platform/api/schema";
import { MEETUP_CHAT } from "./meetup-chat.js";
import type { MeetupChat } from "./meetup-chat.js";
import { activityIdea, meetup, meetupAttendanceSharing, meetupRsvp, quickInvite } from "./schema.js";

const sibling = alias(meetup, "sibling");

/**
 * Meetups' part of Home's Recent Activity: new Meetups, open quick invites and Activity Ideas, and who is going. Whatever was
 * made by a member who is inactive or has a block with the viewer is left out.
 */
@Injectable()
export class MeetupsActivity {
  constructor(
    @Inject(MEMBER_BLOCKS) private readonly blocks: MemberBlocks,
    @Inject(MemberVisibility) private readonly visibility: MemberVisibility,
    @Inject(MEETUP_CHAT) private readonly chat: MeetupChat,
  ) {}

  activity(tx: AreaTransaction, viewer: AreaMember, since: Date, limit: number): CommunityActivityItem[] {
    const now = new Date();
    const blocked = [...this.blocks.blockedWith(tx, viewer.communityId, viewer.id)];
    // For a query that joins the member as `membership`, with their account.
    const shown = (member: SQLiteColumn) => and(activeCommunityMember(), blocked.length ? notInArray(member, blocked) : undefined);
    return newestActivity([
      ...this.newMeetups(tx, viewer, shown, since, limit), ...this.openInvites(tx, viewer, shown, since, now),
      ...this.openIdeas(tx, viewer, shown, since, now, limit), ...this.attendance(tx, viewer, shown, since),
    ], limit);
  }

  /** A standing series is one entry, its earliest date that was not cancelled, so the dates added later are never news. */
  private newMeetups(tx: AreaTransaction, { communityId }: AreaMember, shown: Shown, since: Date, limit: number): CommunityActivityItem[] {
    const earlier = tx.select({ id: sibling.id }).from(sibling).where(and(
      eq(sibling.communityId, meetup.communityId), eq(sibling.seriesId, meetup.seriesId), ne(sibling.status, "cancelled"),
      or(lt(sibling.createdAt, meetup.createdAt), and(eq(sibling.createdAt, meetup.createdAt), lt(sibling.id, meetup.id))),
    ));
    return tx.select({ id: meetup.id, title: meetup.title, createdAt: meetup.createdAt }).from(meetup)
      .innerJoin(membership, and(eq(membership.communityId, meetup.communityId), eq(membership.id, meetup.organizerId)))
      .innerJoin(user, eq(user.id, membership.accountId))
      .where(and(
        eq(meetup.communityId, communityId), ne(meetup.status, "cancelled"), gte(meetup.createdAt, since),
        or(isNull(meetup.seriesId), notExists(earlier)), shown(meetup.organizerId),
      )).orderBy(desc(meetup.createdAt), desc(meetup.id)).limit(limit).all()
      .map(({ id, title, createdAt }) => ({ kind: "meetup", key: "meetup-" + id, createdAt: createdAt.toISOString(), meetupId: id, title }));
  }

  private openInvites(tx: AreaTransaction, { communityId }: AreaMember, shown: Shown, since: Date, now: Date): CommunityActivityItem[] {
    const invites = tx.select({ id: quickInvite.id, title: quickInvite.title, startAt: quickInvite.startAt, organizerName: membership.displayName })
      .from(quickInvite)
      .innerJoin(membership, and(eq(membership.communityId, quickInvite.communityId), eq(membership.id, quickInvite.organizerId)))
      .innerJoin(user, eq(user.id, membership.accountId))
      .where(and(
        eq(quickInvite.communityId, communityId), isNull(quickInvite.cancelledAt), gt(quickInvite.startAt, now), shown(quickInvite.organizerId),
      )).all();
    if (!invites.length) return [];
    const posted = this.chat.quickInvitesPostedAt(tx, communityId, invites.map(({ id }) => id));
    return invites.flatMap(({ id, title, startAt, organizerName }): CommunityActivityItem[] => {
      // An invite starts within a day of being posted, so without a post in Chat this is the earliest it can be.
      const createdAt = posted.get(id) ?? new Date(startAt.getTime() - quickInviteWindowMs);
      return createdAt < since ? [] : [{
        kind: "quick-invite", key: "quick-invite-" + id, createdAt: createdAt.toISOString(), inviteId: id, title, organizerName, startAt: startAt.toISOString(),
      }];
    });
  }

  private openIdeas(tx: AreaTransaction, { communityId }: AreaMember, shown: Shown, since: Date, now: Date, limit: number): CommunityActivityItem[] {
    return tx.select({ id: activityIdea.id, title: activityIdea.title, createdAt: activityIdea.createdAt, authorName: membership.displayName })
      .from(activityIdea)
      .innerJoin(membership, and(eq(membership.communityId, activityIdea.communityId), eq(membership.id, activityIdea.authorId)))
      .innerJoin(user, eq(user.id, membership.accountId))
      .where(and(
        eq(activityIdea.communityId, communityId), isNull(activityIdea.closedAt), gt(activityIdea.expiresAt, now), gte(activityIdea.createdAt, since),
        shown(activityIdea.authorId),
      )).orderBy(desc(activityIdea.createdAt), desc(activityIdea.id)).limit(limit).all()
      .map(({ id, title, createdAt, authorName }) => ({
        kind: "activity-idea", key: "activity-idea-" + id, createdAt: createdAt.toISOString(), ideaId: id, title, authorName,
      }));
  }

  /**
   * One entry per Meetup for the recent Yes replies to its current proposal, naming the latest. It counts only members who share
   * their attendance, are visible to the viewer, and have no block with the organizer.
   */
  private attendance(tx: AreaTransaction, { id: viewerId, communityId, community }: AreaMember, shown: Shown, since: Date): CommunityActivityItem[] {
    if (!featureEnabled(community, "attendee-names")) return [];
    const replies = tx.select({
      meetupId: meetup.id, title: meetup.title, startAt: meetup.startAt, createdAt: meetup.createdAt, organizerId: meetup.organizerId,
      memberId: membership.id, memberName: membership.displayName,
    }).from(meetupRsvp)
      .innerJoin(meetup, and(
        eq(meetup.communityId, meetupRsvp.communityId), eq(meetup.id, meetupRsvp.meetupId), eq(meetup.proposalRevision, meetupRsvp.proposalRevision),
      ))
      .innerJoin(membership, and(eq(membership.communityId, meetupRsvp.communityId), eq(membership.id, meetupRsvp.memberId)))
      .innerJoin(user, eq(user.id, membership.accountId))
      .leftJoin(meetupAttendanceSharing, and(
        eq(meetupAttendanceSharing.communityId, meetupRsvp.communityId), eq(meetupAttendanceSharing.memberId, meetupRsvp.memberId),
      ))
      .where(and(
        // Replies close when a Meetup starts, so one that started before the window has no recent reply.
        eq(meetup.communityId, communityId), gt(meetup.startAt, since), ne(meetup.status, "cancelled"), eq(meetupRsvp.answer, "yes"),
        // A missing setting row means the member shows their name.
        or(isNull(meetupAttendanceSharing.shown), eq(meetupAttendanceSharing.shown, true)),
        or(isNotNull(meetup.seriesId), ne(meetupRsvp.memberId, meetup.organizerId)), shown(meetupRsvp.memberId),
      )).all();
    if (!replies.length) return [];
    const organizerIds = [...new Set(replies.map(({ organizerId }) => organizerId))];
    const organizers = new Map([...this.visibility.visibleIds(tx, { communityId, viewerId, subjectIds: organizerIds })]
      .map((id) => [id, this.blocks.blockedWith(tx, communityId, id)]));
    const posted = this.chat.attendancePostedAt(tx, communityId, [...new Set(replies.map(({ meetupId }) => meetupId))]);
    const recent = replies.flatMap((reply) => {
      const hidden = organizers.get(reply.organizerId);
      // A reply carries no time. Without a notice in Chat, the earliest it can be is when the Meetup was proposed.
      const at = posted.get(reply.meetupId)?.get(reply.memberId) ?? reply.createdAt;
      return !hidden || hidden.has(reply.memberId) || at < since ? [] : [{ ...reply, at }];
    }).sort((a, b) => b.at.getTime() - a.at.getTime() || (a.memberId < b.memberId ? -1 : 1));
    return [...Map.groupBy(recent, ({ meetupId }) => meetupId).values()].flatMap((going): CommunityActivityItem[] => {
      const [latest] = going;
      return latest ? [{
        kind: "attendance", key: "attendance-" + latest.meetupId, createdAt: latest.at.toISOString(), meetupId: latest.meetupId, title: latest.title,
        memberName: latest.memberName, otherCount: going.length - 1, startAt: latest.startAt.toISOString(),
      }] : [];
    });
  }
}

type Shown = (member: SQLiteColumn) => ReturnType<typeof and>;
