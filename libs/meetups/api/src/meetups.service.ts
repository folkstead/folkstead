import { canAdminister } from "#contracts/community";
import { createHash, randomUUID } from "node:crypto";
import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, count, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, ne, notExists, notInArray, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { z } from "zod";
import type { SQL } from "drizzle-orm";
import { dashboardMeetupLimit } from "#communities/contracts";
import type { CommunitiesDashboard } from "#communities/contracts";
import { meetupNoticeChangeSchema, meetupTimeOptions, parseProjectedMeetupDate } from "#contracts/meetup";
import type {
  ApplyMeetupSeriesEdit, ChangeMeetupWelcome, CreateMeetup, MeetupCancellation, MeetupChangeField, MeetupChangeNotice, MeetupDetail, MeetupListQuery, MeetupNoticeChange,
  MeetupSeriesEdit, MeetupSeriesEditPreview, MeetupSeriesProposal, MeetupSeriesProposalPreview, MeetupUpdateChange,
  MeetupRsvp, MeetupSummary, MeetupTransition, SaveMeetupFeedback, SaveMeetupTimeSuggestion, UpdateMeetup,
} from "#contracts/meetup";
import { dashboardCommunityColumns, projectDashboardCommunity } from "#communities/api";
import type { AreaMember } from "#communities/api";
import type { Database, MemberBlocks } from "#platform/api";
import { canWriteFeedback, feedbackFor, feedbackNote, hasFeedback } from "./meetup-feedback.js";
import { canWriteTimeSuggestion, expireMeetupTimeSuggestions, memberTimeSuggestion, timeSuggestionsFor, timeSuggestionsOpen } from "./meetup-time-suggestions.js";
import { carriedReplies, saveCarriedReplies } from "./carried-replies.js";
import { changeWelcome, endWelcome, welcomeFor } from "./meetup-welcome.js";
import { activeCommunityMember, CommunityWakeups, featureEnabled, MEMBER_BLOCKS, MemberVisibility, MembershipGuard, recordCommunityActivity, requireFeature, DATABASE } from "#platform/api";
import { community, communityLogo, membership, user } from "#platform/api/schema";
import { meetup, meetupAttendanceSharing, meetupChangeNotice, meetupFeedback, meetupMutation, meetupRsvp, meetupSeries, meetupSeriesRule, meetupTimeSuggestion } from "./schema.js";
import { activeSeries, projectedMeetupSeriesDate, projectedMeetupSeriesDates, refillMeetupSeries, savedMeetupSeriesDate, useMeetupSeriesDate } from "./meetup-series-dates.js";
import { loadMeetupSeriesSchedule, previewNewMeetupSeries } from "./meetup-series.js";
import { planSeriesEdit } from "./meetup-series-edit.js";
import { attendanceShown } from "./attendance-sharing.js";
import { AttendanceNotices } from "./attendance-notices.js";
import { MeetupPhotosService } from "./meetup-photos.service.js";
import { MEETUP_CHAT } from "./meetup-chat.js";
import type { MeetupChat } from "./meetup-chat.js";
import { ActivityIdeasService } from "./activity-ideas.service.js";
import { MEETUP_ALERTS } from "./meetup-alerts.js";
import { canReplyToMeetup } from "./meetup-reply-eligibility.js";
import type { MeetupAlerts } from "./meetup-alerts.js";

const pageSize = 20;
const minute = 60_000;
const noticeLifetime = 30 * 24 * 60 * minute;
const otherDate = alias(meetup, "other_date");
type MeetupRow = typeof meetup.$inferSelect;
type DateRow = MeetupRow | NonNullable<ReturnType<typeof projectedMeetupSeriesDate>>;
type MeetupMember = typeof membership.$inferSelect;
type SeriesRepeat = Pick<MeetupSeriesProposal, "frequency" | "monthlyPosition" | "endDate">;
export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type ViewerMembership = string | typeof membership.id;

function meetupBucket(row: typeof meetup | typeof otherDate, now: number, past: boolean) {
  const endAt = sql`${row.startAt} + ${row.durationMinutes} * ${minute}`;
  return past ? or(sql`${endAt} <= ${now}`, and(isNotNull(row.seriesId), eq(row.status, "cancelled")))
    : and(sql`${endAt} > ${now}`, or(isNull(row.seriesId), ne(row.status, "cancelled")));
}

/** Select the representative before cursor and priority filters so sibling dates cannot take extra slots. */
export function seriesRepresentative(tx: Transaction, now: number, past = false) {
  const compare = past ? gt : lt;
  const closer = tx.select({ id: otherDate.id }).from(otherDate).where(and(
    eq(otherDate.communityId, meetup.communityId), eq(otherDate.seriesId, meetup.seriesId), meetupBucket(otherDate, now, past),
    or(compare(otherDate.startAt, meetup.startAt), and(eq(otherDate.startAt, meetup.startAt), compare(otherDate.id, meetup.id))),
  ));
  return or(isNull(meetup.seriesId), notExists(closer));
}

export function currentReply(viewer: ViewerMembership) {
  return and(
    eq(meetupRsvp.communityId, meetup.communityId), eq(meetupRsvp.meetupId, meetup.id),
    eq(meetupRsvp.memberId, viewer), eq(meetupRsvp.proposalRevision, meetup.proposalRevision),
  );
}

export function upcomingConfirmed(now: Date) {
  return and(gt(meetup.startAt, now), eq(meetup.status, "confirmed"));
}

/** A stale tab cannot carry a reply across a new session, even for the same account. */
function replyClaim(sessionId: string, memberId: string) {
  return fingerprint(["dashboard-reply", sessionId, memberId]);
}

function dashboardProposal(now: Date, viewer: ViewerMembership) {
  return and(gt(meetup.startAt, now), eq(meetup.status, "proposed"),
    or(ne(meetup.organizerId, viewer), isNotNull(meetup.seriesId)));
}

export function upcomingNeedsReply(now: Date, viewer: ViewerMembership) {
  return and(dashboardProposal(now, viewer), isNull(meetupRsvp.answer));
}

export type ProposalDetails = ReturnType<typeof schedule>;

type Change =
  | { action: "edit"; input: UpdateMeetup }
  | { action: "series-edit"; input: ApplyMeetupSeriesEdit }
  | { action: "confirm"; input: MeetupTransition }
  | { action: "cancel"; input: MeetupCancellation }
  | { action: "rsvp"; input: MeetupRsvp };

export function stale() {
  return new ConflictException({ code: "MEETUP_STALE", message: "Refresh the meetup and review the changes before trying again." });
}

function unavailable() {
  return new ConflictException({ code: "MEETUP_ACTION_UNAVAILABLE" });
}

function operationConflict() {
  return new ConflictException({ code: "MEETUP_OPERATION_CONFLICT" });
}

export function inputError(field: string, message: string) {
  return new BadRequestException({ code: "INVALID_INPUT", fieldErrors: { [field]: [message] } });
}

export function fingerprint(input: object) {
  return createHash("sha256").update(JSON.stringify(input)).digest("hex");
}

export function timeChoice(input: Pick<CreateMeetup, "localStart" | "planningZone" | "utcOffsetMinutes">) {
  return meetupTimeOptions(input.localStart, input.planningZone)
    .find((option) => option.utcOffsetMinutes === input.utcOffsetMinutes);
}

function schedule(input: CreateMeetup, choice: ReturnType<typeof timeChoice>) {
  if (!choice) throw inputError("localStart", "Choose an existing date and time for this planning zone.");
  return {
    title: input.title,
    description: input.description,
    startAt: new Date(choice.startAt),
    planningZone: input.planningZone,
    durationMinutes: input.durationMinutes,
    mode: input.mode,
    location: input.location,
    meetingUrl: input.meetingUrl,
    arrivalNote: input.arrivalNote,
  };
}

/** The rule a new series stores. A monthly rule repeats on the first date's weekday. */
function seriesRuleRepeat({ frequency, monthlyPosition, endDate }: SeriesRepeat, localStart: string) {
  return { frequency, endDate, ...(frequency !== "monthly" ? {} : {
    monthlyWeekday: new Date(localStart.slice(0, 10) + "T00:00Z").getUTCDay(), monthlyPosition,
  }) };
}

function seriesProposalReview(actor: MeetupMember, input: CreateMeetup, repeat: SeriesRepeat, startAt: Date, now: Date): MeetupSeriesProposalPreview {
  if (startAt <= now) throw inputError("localStart", "Choose a future start time.");
  const { localStart, planningZone, durationMinutes } = input;
  if (repeat.endDate !== null && (!z.iso.date().safeParse(repeat.endDate).success || repeat.endDate < localStart.slice(0, 10))) {
    throw inputError("endDate", "Choose an end date on or after the first meetup.");
  }
  const dates = previewNewMeetupSeries({ ...seriesRuleRepeat(repeat, localStart), fromOrdinal: 0, localStart, durationMinutes },
    planningZone, startAt, now);
  return { revision: fingerprint([actor.communityId, actor.id, input, repeat, dates]), dates };
}

function noticeTime({ startAt, planningZone }: Pick<MeetupRow, "startAt" | "planningZone">) {
  return { startAt: startAt.toISOString(), planningZone };
}

function describeUpdate(row: DateRow, details: ProposalDetails): MeetupUpdateChange | undefined {
  const fields: MeetupChangeField[] = [];
  const moved = row.startAt.getTime() !== details.startAt.getTime();
  const zoneChanged = row.planningZone !== details.planningZone;
  const durationChanged = row.durationMinutes !== details.durationMinutes;
  if (moved) fields.push("start");
  if (zoneChanged) fields.push("planning-zone");
  if (durationChanged) fields.push("duration");
  if (row.mode !== details.mode) fields.push("participation");
  if (row.location !== details.location) fields.push("location");
  if (row.meetingUrl !== details.meetingUrl) fields.push("meeting-link");
  if (row.arrivalNote !== details.arrivalNote) fields.push("arrival-note");
  if (fields.length) return {
    kind: "updated", fields, previousTime: moved || zoneChanged ? noticeTime(row) : null,
    ...(durationChanged ? { previousDurationMinutes: row.durationMinutes } : {}),
  };
}

function unseenNotice(now: Date) {
  return and(isNull(meetupChangeNotice.dismissedAt), gt(meetupChangeNotice.changedAt, new Date(now.getTime() - noticeLifetime)));
}

function permissions(row: DateRow, actor: MeetupMember, now: Date) {
  const organizer = row.organizerId === actor.id;
  const manager = organizer || canAdminister(actor.role);
  const open = row.status !== "cancelled";
  const upcoming = row.startAt > now;
  const beforeEnd = row.startAt.getTime() + row.durationMinutes * minute > now.getTime();
  return {
    canEdit: manager && open,
    canReschedule: organizer && open && upcoming,
    canConfirm: organizer && row.status === "proposed" && upcoming,
    canCancel: manager && open && beforeEnd,
    ...(manager && open && upcoming && row.seriesId !== null ? { canCancelFollowing: true as const } : {}),
    canRsvp: canReplyToMeetup(row, actor.id, now),
    canJoin: row.status === "confirmed" && row.mode !== "in-person" && beforeEnd,
  };
}

function summary(row: DateRow, organizerDisplayName: string | null): MeetupSummary {
  return {
    id: row.id,
    title: row.title,
    mode: row.mode,
    status: row.status,
    startAt: row.startAt.toISOString(),
    planningZone: row.planningZone,
    durationMinutes: row.durationMinutes,
    organizerDisplayName,
    ...(row.seriesId !== null ? { seriesId: row.seriesId } : {}),
  };
}

function replyPriority(row: MeetupRow, organizerDisplayName: string | null, replyVersion: number | null, ownAttendanceShown: boolean) {
  return {
    id: row.id, title: row.title, startAt: row.startAt.toISOString(), durationMinutes: row.durationMinutes,
    mode: row.mode, location: row.location, organizerDisplayName, proposalRevision: row.proposalRevision, ownAttendanceShown,
    ownRsvp: { answer: null, participationMode: null, declineReason: null, version: replyVersion ?? 0 },
  };
}

function compareSeriesDates(a: DateRow, b: DateRow) {
  return a.startAt.getTime() - b.startAt.getTime() || (a.seriesOrdinal ?? 0) - (b.seriesOrdinal ?? 0);
}

@Injectable()
export class MeetupsService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(MembershipGuard) private readonly memberships: MembershipGuard,
    @Inject(MEETUP_CHAT) private readonly chat: MeetupChat,
    @Inject(MEMBER_BLOCKS) private readonly blocks: MemberBlocks,
    @Inject(MemberVisibility) private readonly visibility: MemberVisibility,
    @Inject(AttendanceNotices) private readonly attendance: AttendanceNotices,
    @Inject(ActivityIdeasService) private readonly ideas: ActivityIdeasService,
    @Inject(MeetupPhotosService) private readonly photos: MeetupPhotosService,
    @Inject(MEETUP_ALERTS) private readonly alert: MeetupAlerts,
    @Inject(CommunityWakeups) private readonly wakeups: CommunityWakeups,
  ) {}

  // The active member and the community's row, once Meetups (or the sub-feature named, which a Meetups switch also covers) is on there.
  private access(accountId: string, communityId: string, feature: "meetups" | "meetup-feedback" = "meetups") {
    const access = this.memberships.require(accountId, communityId);
    requireFeature(access.community, feature);
    return access;
  }

  list(accountId: string, communityId: string, { view, cursor }: MeetupListQuery) {
    return this.db.transaction((tx) => {
      const { membership: actor } = this.access(accountId, communityId);
      const now = Date.now();
      const past = view === "past";
      const scope = eq(meetup.communityId, communityId);
      const representative = seriesRepresentative(tx, now, past);
      const scoped = and(scope, meetupBucket(meetup, now, past), representative);
      const position = cursor
        ? tx.select({ startAt: meetup.startAt }).from(meetup).where(and(scoped, eq(meetup.id, cursor))).get()
        : undefined;
      if (cursor && !position) throw new BadRequestException({ code: "INVALID_CURSOR" });
      const compare = past ? lt : gt;
      const fromCursor = cursor && position
        ? or(compare(meetup.startAt, position.startAt), and(eq(meetup.startAt, position.startAt), compare(meetup.id, cursor)))
        : undefined;
      const order = past ? desc : asc;
      const selectRows = (condition: SQL | undefined, limit: number, ordering = asc, withTotal = false) => tx.select({
        row: meetup,
        organizerDisplayName: sql<string | null>`case when ${activeCommunityMember()} then ${membership.displayName} end`,
        ownAnswer: meetupRsvp.answer,
        replyVersion: meetupRsvp.version,
        total: (withTotal ? sql`count(*) over ()` : sql`0`).mapWith(Number),
      }).from(meetup)
        .leftJoin(membership, and(eq(meetup.organizerId, membership.id), eq(meetup.communityId, membership.communityId)))
        .leftJoin(user, eq(membership.accountId, user.id))
        .leftJoin(meetupRsvp, currentReply(actor.id))
        .where(condition)
        .orderBy(ordering(meetup.startAt), ordering(meetup.id)).limit(limit).all();
      const project = ({ row, organizerDisplayName, ownAnswer }: ReturnType<typeof selectRows>[number]) => ({
        ...summary(row, organizerDisplayName), ownAnswer,
        ...(row.organizerId === actor.id ? { viewerIsOrganizer: true as const } : {}),
      });
      const nextConfirmed = past ? undefined : selectRows(and(scope, representative, upcomingConfirmed(new Date(now))), 1)[0];
      const needsReply = past ? [] : selectRows(and(scope, representative, upcomingNeedsReply(new Date(now), actor.id)), 3, asc, true);
      const ownAttendanceShown = needsReply.length > 0 && attendanceShown(tx, communityId, actor.id);
      const rows = selectRows(and(scoped, fromCursor), pageSize + 1, order);
      const page = rows.slice(0, pageSize);
      return {
        items: page.map(project),
        nextCursor: rows.length > pageSize ? page.at(-1)?.row.id ?? null : null,
        nextConfirmed: nextConfirmed ? project(nextConfirmed) : null,
        needsReplyTotal: needsReply[0]?.total ?? 0,
        needsReply: needsReply.map((entry) => ({
          ...project(entry),
          ...replyPriority(entry.row, entry.organizerDisplayName, entry.replyVersion, ownAttendanceShown),
        })),
        changeNotices: past ? [] : this.listNotices(tx, actor, new Date(now)),
      };
    });
  }

  dismissNotice(accountId: string, communityId: string, meetupId: string, version: number) {
    return this.db.transaction((tx) => {
      const { membership: actor } = this.access(accountId, communityId);
      tx.update(meetupChangeNotice).set({ dismissedAt: new Date() }).where(and(
        eq(meetupChangeNotice.communityId, communityId), eq(meetupChangeNotice.meetupId, meetupId),
        eq(meetupChangeNotice.memberId, actor.id), eq(meetupChangeNotice.version, version), isNull(meetupChangeNotice.dismissedAt),
      )).run();
    }, { behavior: "immediate" });
  }

  private listNotices(tx: Transaction, actor: MeetupMember, now: Date, meetupId?: string): MeetupChangeNotice[] {
    const notices = tx.select({
      row: meetup, changeData: meetupChangeNotice.change, version: meetupChangeNotice.version, ownAnswer: meetupRsvp.answer,
    }).from(meetupChangeNotice).innerJoin(meetup, and(
      eq(meetup.communityId, meetupChangeNotice.communityId), eq(meetup.id, meetupChangeNotice.meetupId),
    )).leftJoin(meetupRsvp, currentReply(actor.id)).where(and(
      eq(meetupChangeNotice.communityId, actor.communityId), eq(meetupChangeNotice.memberId, actor.id), unseenNotice(now),
      meetupId === undefined ? undefined : eq(meetupChangeNotice.meetupId, meetupId),
    )).orderBy(desc(meetupChangeNotice.changedAt), asc(meetupChangeNotice.meetupId)).all();
    return notices.map(({ row, changeData, version, ownAnswer }) => {
      const change = meetupNoticeChangeSchema.parse(changeData);
      // A member who has since changed a carried Yes is no longer told that it stands.
      if (change.kind === "updated" && ownAnswer !== "yes") delete change.replyCarried;
      return {
        meetupId: row.id, title: row.title, version, change,
        currentTime: change.kind === "updated" && change.previousTime ? noticeTime(row) : null,
        ...(change.kind === "updated" && change.previousDurationMinutes !== undefined ? { currentDurationMinutes: row.durationMinutes } : {}),
        needsReply: change.kind === "updated" && ownAnswer === null && permissions(row, actor, now).canRsvp,
      };
    });
  }

  /**
   * The Meetups sections of the Communities Dashboard, for the memberships core passes: members of communities where Meetups is
   * on. Reads in core's transaction. Each section is the next ones by start time across those communities, and its total is what the
   * same query finds without the limit. Like Home, it leaves out organizers who have a block with the member.
   */
  dashboard(tx: Transaction, members: readonly AreaMember[], sessionId: string): Required<Pick<CommunitiesDashboard, "upcoming" | "upcomingTotal" | "needsReply" | "needsReplyTotal">> {
    const now = new Date();
    const select = this.dashboardRows(tx, members, now, sessionId);
    const upcoming = select(upcomingConfirmed(now));
    const needsReply = select(upcomingNeedsReply(now, membership.id));
    return { upcoming: upcoming.rows, upcomingTotal: upcoming.total, needsReply: needsReply.rows, needsReplyTotal: needsReply.total };
  }

  private dashboardRows(tx: Transaction, members: readonly AreaMember[], now: Date, sessionId: string) {
    const ids = members.map(({ id }) => id);
    const namesOn = new Set(members.filter((member) => featureEnabled(member.community, "attendee-names")).map(({ id }) => id));
    // An organizer is a membership of one community, so a block in one community never reaches another.
    const blocked = members.flatMap(({ id, communityId }) => [...this.blocks.blockedWith(tx, communityId, id)]);
    return (eligibility: SQL | undefined) => {
      const found = tx.select({
        total: sql`count(*) over ()`.mapWith(Number), organizerId: meetup.organizerId, memberId: membership.id, startAt: meetup.startAt,
        mode: meetup.mode, status: meetup.status, seriesId: meetup.seriesId,
        proposalRevision: meetup.proposalRevision, replyVersion: meetupRsvp.version,
        row: { id: meetup.id, title: meetup.title, durationMinutes: meetup.durationMinutes, ownAnswer: meetupRsvp.answer, ...dashboardCommunityColumns },
      }).from(membership)
        .innerJoin(community, eq(community.id, membership.communityId))
        .leftJoin(communityLogo, eq(communityLogo.communityId, community.id))
        .innerJoin(meetup, eq(meetup.communityId, membership.communityId))
        .leftJoin(meetupRsvp, currentReply(membership.id))
        .where(and(
          inArray(membership.id, ids), blocked.length > 0 ? notInArray(meetup.organizerId, blocked) : undefined,
          seriesRepresentative(tx, now.getTime()), eligibility,
        ))
        .orderBy(asc(meetup.startAt), asc(meetup.id)).limit(dashboardMeetupLimit).all();
      return {
        total: found[0]?.total ?? 0,
        rows: found.map(({ organizerId, memberId, startAt, row, mode, status, seriesId, proposalRevision, replyVersion }) => ({
          ...(canReplyToMeetup({ organizerId, startAt, status, seriesId }, memberId, now) &&
            { reply: { claim: replyClaim(sessionId, memberId), mode, proposalRevision, replyVersion: replyVersion ?? 0, canRsvp: true, namesOn: namesOn.has(memberId) } }),
          ...projectDashboardCommunity(row), startAt: startAt.toISOString(),
          ...(organizerId === memberId ? { viewerIsOrganizer: true as const } : {}),
        })),
      };
    };
  }

  /** Check scope and eligibility even after answering or falling outside the first page. */
  private dashboardRow(tx: Transaction, actor: AreaMember, id: string, scope: { sessionId: string; claim: string }, now: Date) {
    const select = this.dashboardRows(tx, [actor], now, scope.sessionId);
    const row = scope.claim === replyClaim(scope.sessionId, actor.id) && select(eq(meetup.id, id)).rows[0];
    if (!row || !row.reply) throw new NotFoundException({ code: "MEETUP_NOT_FOUND" });
    return { ...row, reply: row.reply };
  }

  dashboardReply(accountId: string, communityId: string, id: string, scope: { sessionId: string; claim: string }) {
    return this.db.transaction((tx) => {
      const access = this.access(accountId, communityId);
      const memberId = access.membership.id;
      const row = this.dashboardRow(tx, { ...access.membership, community: access.community }, id, scope, new Date());
      const own = tx.select({ participationMode: meetupRsvp.participationMode, declineReason: meetupRsvp.declineReason })
        .from(meetupRsvp).where(and(eq(meetupRsvp.communityId, communityId), eq(meetupRsvp.meetupId, id),
          eq(meetupRsvp.memberId, memberId), eq(meetupRsvp.proposalRevision, row.reply.proposalRevision))).get();
      return {
        row, ownAttendanceShown: attendanceShown(tx, communityId, memberId),
        ownRsvp: { answer: row.ownAnswer, version: row.reply.replyVersion, participationMode: own?.participationMode ?? null, declineReason: own?.declineReason ?? null },
      };
    });
  }

  /** The member's Meetups Home data. Core calls it for a member of a community where Meetups is on. */
  priorities(tx: Transaction, actor: MeetupMember) {
    const now = new Date();
    const blocked = [...this.blocks.blockedWith(tx, actor.communityId, actor.id)];
    const scope = and(
      eq(meetup.communityId, actor.communityId),
      blocked.length > 0 ? notInArray(meetup.organizerId, blocked) : undefined,
    );
    const select = (eligibility: SQL | undefined, limit: number) => tx.select({
      row: meetup, reply: meetupRsvp, total: sql`count(*) over ()`.mapWith(Number),
    }).from(meetup)
      .leftJoin(meetupRsvp, currentReply(actor.id))
      .where(and(scope, seriesRepresentative(tx, now.getTime()), eligibility))
      .orderBy(asc(meetup.startAt), asc(meetup.id))
      .limit(limit)
      .all();
    const project = (row: DateRow) => ({
      id: row.id, title: row.title, startAt: row.startAt.toISOString(), durationMinutes: row.durationMinutes,
    });
    const next = select(upcomingConfirmed(now), 1)[0];
    const replies = select(upcomingNeedsReply(now, actor.id), 3);
    const ownAttendanceShown = replies.length > 0 && attendanceShown(tx, actor.communityId, actor.id);
    const gainingInterest = this.ideas.priorities(tx, actor, now);
    return {
      nextConfirmed: next ? {
        ...project(next.row), ownAnswer: next.reply?.answer ?? null,
        ...(next.row.organizerId === actor.id ? { viewerIsOrganizer: true as const } : {}),
      } : null,
      needsReplyTotal: replies[0]?.total ?? 0,
      needsReply: replies.map(({ row, reply }) =>
        replyPriority(row, this.organizerName(tx, actor.communityId, row.organizerId), reply?.version ?? null, ownAttendanceShown)),
      // Home and the agenda read the same member-scoped notices.
      changeNotices: this.listNotices(tx, actor, now),
      ...(gainingInterest.length ? { gainingInterest } : {}),
    };
  }

  seriesDates(accountId: string, communityId: string, seriesId: string) {
    return this.db.transaction((tx) => {
      const { membership: actor } = this.access(accountId, communityId);
      const schedule = loadMeetupSeriesSchedule(tx, communityId, seriesId);
      if (!schedule) throw new NotFoundException({ code: "MEETUP_NOT_FOUND" });
      const saved = tx.select({ row: meetup, ownAnswer: meetupRsvp.answer }).from(meetup)
        .leftJoin(meetupRsvp, currentReply(actor.id))
        .where(and(eq(meetup.communityId, communityId), eq(meetup.seriesId, seriesId))).all();
      const projected = activeSeries(tx, communityId, seriesId) ? projectedMeetupSeriesDates(schedule, new Date()) : [];
      const dates = [...saved, ...projected.map((row) => ({ row, ownAnswer: null }))]
        .sort((a, b) => compareSeriesDates(a.row, b.row));
      const title = schedule.rules[0]?.template?.title ?? dates[0]?.row.title;
      if (!title) throw new NotFoundException({ code: "MEETUP_NOT_FOUND" });
      const organizerDisplayName = this.organizerName(tx, communityId, schedule.organizerId);
      return { title, dates: dates.map(({ row, ownAnswer }) => ({ ...summary(row, organizerDisplayName), ownAnswer })) };
    });
  }

  cancellationPreview(accountId: string, communityId: string, id: string) {
    return this.db.transaction((tx) => {
      const { membership: actor } = this.access(accountId, communityId);
      const now = new Date();
      const target = parseProjectedMeetupDate(id);
      const saved = target ? savedMeetupSeriesDate(tx, communityId, target) : this.find(tx, communityId, id);
      const row = saved ?? (target && projectedMeetupSeriesDate(tx, communityId, target, now));
      if (!row || !permissions(row, actor, now).canCancelFollowing) throw unavailable();
      if (saved && target) useMeetupSeriesDate(tx, communityId, target, now, saved);
      const review = this.followingCancellation(tx, row, now);
      const organizerDisplayName = this.organizerName(tx, communityId, row.organizerId);
      return {
        revision: review.revision, expectedVersion: row.version,
        dates: review.dates.map((date) => ({ ...summary(date, organizerDisplayName), ownAnswer: null })),
      };
    });
  }

  seriesEditPreview(accountId: string, communityId: string, id: string, input: MeetupSeriesEdit): MeetupSeriesEditPreview {
    return this.db.transaction((tx) => {
      const { membership: actor } = this.access(accountId, communityId);
      const now = new Date();
      const target = parseProjectedMeetupDate(id);
      const saved = target ? savedMeetupSeriesDate(tx, communityId, target) : this.find(tx, communityId, id);
      const row = saved ?? (target && projectedMeetupSeriesDate(tx, communityId, target, now));
      if (!row) throw stale();
      if (saved && target) useMeetupSeriesDate(tx, communityId, target, now, saved);
      const { revision, dates, changedRules, monthlyRule } = this.seriesEditPlan(tx, actor, row, input, now);
      return { revision, dates, ruleChanged: changedRules.length > 0, ...(monthlyRule ? { monthlyRule } : {}) };
    });
  }

  private seriesEditPlan(tx: Transaction, actor: MeetupMember, row: DateRow, input: MeetupSeriesEdit, now: Date) {
    const { communityId, seriesId, seriesOrdinal } = row;
    const allowed = permissions(row, actor, now);
    if (!allowed.canEdit || row.startAt <= now || seriesId === null || seriesOrdinal === null) throw unavailable();
    if (row.version !== input.edit.expectedVersion) throw stale();
    const series = loadMeetupSeriesSchedule(tx, communityId, seriesId);
    const rule = series?.rules.findLast(({ fromOrdinal }) => fromOrdinal <= seriesOrdinal);
    if (!series || !rule || (input.scope === "future" && (!rule.template || !activeSeries(tx, communityId, seriesId)
      || seriesOrdinal >= (series.stopBeforeOrdinal ?? Infinity)))) throw unavailable();
    if (input.endDate !== undefined && (!allowed.canReschedule || series.stopBeforeOrdinal !== null)) throw unavailable();
    const details = schedule(input.edit, timeChoice(input.edit));
    this.validateDateEdit(tx, actor, row, details, now);
    const review = planSeriesEdit(tx, series, row, input, details, now);
    for (const entry of review.writes) if (entry.details) this.validateDateEdit(tx, actor, entry.row, entry.details, now);
    const revision = fingerprint({
      input, seriesId, seriesOrdinal, stop: series.stopBeforeOrdinal,
      rules: input.scope === "future" ? series.rules.filter(({ fromOrdinal }) => fromOrdinal >= rule.fromOrdinal) : undefined,
      dates: review.snapshot,
    });
    return { ...review, revision };
  }

  private organizerName(tx: Transaction, communityId: string, organizerId: string) {
    return tx.select({ displayName: membership.displayName }).from(membership)
      .innerJoin(user, eq(user.id, membership.accountId))
      .where(and(eq(membership.communityId, communityId), eq(membership.id, organizerId), activeCommunityMember())).get()?.displayName ?? null;
  }

  private followingCancellation(tx: Transaction, row: DateRow, now: Date) {
    const { communityId, seriesId, seriesOrdinal } = row;
    if (seriesId === null || seriesOrdinal === null) throw unavailable();
    const schedule = loadMeetupSeriesSchedule(tx, communityId, seriesId);
    if (!schedule) throw unavailable();
    const scope = and(eq(meetup.communityId, communityId), eq(meetup.seriesId, seriesId),
      gte(meetup.seriesOrdinal, seriesOrdinal), gt(meetup.startAt, now), ne(meetup.status, "cancelled"));
    const saved = tx.select().from(meetup).where(scope).all();
    const replies = tx.select({ meetupId: meetupRsvp.meetupId, memberId: meetupRsvp.memberId, version: meetupRsvp.version })
      .from(meetup).innerJoin(meetupRsvp, and(eq(meetupRsvp.communityId, meetup.communityId), eq(meetupRsvp.meetupId, meetup.id),
        eq(meetupRsvp.proposalRevision, meetup.proposalRevision))).where(scope)
      .orderBy(meetupRsvp.meetupId, meetupRsvp.memberId).all();
    const projected = activeSeries(tx, communityId, seriesId) ? projectedMeetupSeriesDates(schedule, now)
      .filter(({ seriesOrdinal: ordinal }) => ordinal >= seriesOrdinal) : [];
    const dates = [...saved, ...projected].sort(compareSeriesDates);
    // The same reviewed occurrence can have a UUID by the time a projected target is saved.
    const revision = fingerprint({
      seriesId, seriesOrdinal, stop: schedule.stopBeforeOrdinal, rules: schedule.rules, replies,
      dates: dates.map(({ seriesOrdinal, version, proposalRevision, title, startAt, durationMinutes, status }) =>
        [seriesOrdinal, version, proposalRevision, title, startAt, durationMinutes, status]),
    });
    return { dates, revision, saved, seriesId, stopBeforeOrdinal: Math.min(seriesOrdinal, schedule.stopBeforeOrdinal ?? seriesOrdinal) };
  }

  detail(accountId: string, communityId: string, id: string): MeetupDetail {
    return this.db.transaction((tx) => {
      const { membership: actor, community: access } = this.access(accountId, communityId);
      const now = new Date();
      const target = parseProjectedMeetupDate(id);
      const saved = target ? savedMeetupSeriesDate(tx, communityId, target) : this.find(tx, communityId, id);
      const row = target && !saved ? projectedMeetupSeriesDate(tx, communityId, target, now) : saved;
      if (!row) throw new NotFoundException({ code: "MEETUP_NOT_FOUND" });
      const viewerIsOrganizer = row.organizerId === actor.id;
      const eligibleToReply = row.seriesId === null ? ne(membership.id, row.organizerId) : undefined;
      const responses = tx.select({
        memberId: membership.id, displayName: membership.displayName, answer: meetupRsvp.answer,
        participationMode: meetupRsvp.participationMode, shown: meetupAttendanceSharing.shown,
        declineReason: meetupRsvp.declineReason, version: meetupRsvp.version,
      }).from(meetupRsvp)
        .innerJoin(membership, and(eq(meetupRsvp.communityId, membership.communityId), eq(meetupRsvp.memberId, membership.id)))
        .innerJoin(user, eq(user.id, membership.accountId))
        .leftJoin(meetupAttendanceSharing, and(
          eq(meetupAttendanceSharing.communityId, membership.communityId), eq(meetupAttendanceSharing.memberId, membership.id),
        ))
        .where(and(
          eq(meetupRsvp.communityId, communityId), eq(meetupRsvp.meetupId, row.id), eq(meetupRsvp.proposalRevision, row.proposalRevision),
          activeCommunityMember(), eligibleToReply,
        )).orderBy(membership.displayName, membership.id).all();

      // With Attendee Names off the counts stay and no name shows; each member's own choice is kept.
      const namesShown = featureEnabled(access, "attendee-names");
      const counts = { yes: 0, maybe: 0, no: 0 };
      const attendees: MeetupDetail["attendees"] = [];
      const reasons = { time: 0, place: 0, notThisTime: 0, none: 0 };
      for (const { memberId, answer, shown, displayName, participationMode, declineReason } of responses) {
        if (answer) counts[answer]++;
        if (answer === "no") reasons[declineReason === "not-this-time" ? "notThisTime" : declineReason ?? "none"]++;
        // A missing setting row means the member shows their name.
        if (namesShown && (shown ?? true) && participationMode && (answer === "yes" || answer === "maybe")) {
          attendees.push({ displayName, answer, participationMode, ...(memberId === actor.id ? { isViewer: true } : {}) });
        }
      }
      const eligible = viewerIsOrganizer
        ? tx.select({ total: count() }).from(membership).innerJoin(user, eq(user.id, membership.accountId))
          .where(and(eq(membership.communityId, communityId), eligibleToReply, activeCommunityMember())).get()?.total
        : undefined;
      const own = responses.find(({ memberId }) => memberId === actor.id);
      const notice = saved && this.listNotices(tx, actor, now, saved.id)[0];
      const sourceIdea = saved && this.ideas.source(tx, actor, saved.id);
      const allowed = permissions(row, actor, now);
      const series = allowed.canEdit && row.startAt > now && row.seriesId !== null && row.seriesOrdinal !== null
        ? loadMeetupSeriesSchedule(tx, communityId, row.seriesId) : undefined;
      const ordinal = row.seriesOrdinal;
      const rule = ordinal === null ? undefined : series?.rules.findLast(({ fromOrdinal }) => fromOrdinal <= ordinal);
      return {
        ...summary(row, this.organizerName(tx, communityId, row.organizerId)),
        ...(sourceIdea ? { sourceIdea } : {}),
        ...(viewerIsOrganizer ? { viewerIsOrganizer: true } : {}),
        description: row.description,
        location: row.location,
        meetingUrl: row.meetingUrl,
        arrivalNote: row.arrivalNote,
        version: row.version,
        proposalRevision: row.proposalRevision,
        counts,
        attendees,
        awaitingReplyCount: eligible === undefined ? null : eligible - counts.yes - counts.maybe - counts.no,
        // Totals only: a reason is never tied to a name or member id.
        declineReasons: viewerIsOrganizer || actor.role === "owner" ? reasons : null,
        ownRsvp: {
          answer: own?.answer ?? null,
          participationMode: own?.participationMode ?? null,
          declineReason: own?.declineReason ?? null,
          version: own?.version ?? 0,
        },
        ...(notice ? { ownChangeNotice: {
          change: notice.change, currentTime: notice.currentTime, needsReply: notice.needsReply,
          ...(notice.currentDurationMinutes !== undefined ? { currentDurationMinutes: notice.currentDurationMinutes } : {}),
        } } : {}),
        ownAttendanceShown: attendanceShown(tx, communityId, actor.id),
        ...allowed,
        ...(series && rule && ordinal !== null ? { seriesEdit: {
          endDate: rule.endDate, stopped: series.stopBeforeOrdinal !== null, planningZone: series.planningZone,
          canEditFollowing: !!rule.template && ordinal < (series.stopBeforeOrdinal ?? Infinity) && !!activeSeries(tx, communityId, series.id),
        } } : {}),
        feedback: saved && featureEnabled(access, "meetup-feedback") ? feedbackFor(tx, this.visibility, saved, actor.id, now) : null,
        timeSuggestions: timeSuggestionsFor(tx, this.visibility, row, actor.id, now, Boolean(saved)),
        welcome: saved ? welcomeFor(tx, this.visibility, saved, actor.id, own?.answer === "yes" && own.participationMode === "in-person", now) : null,
      };
    });
  }

  create(accountId: string, communityId: string, operationKey: string, input: CreateMeetup) {
    const originalFingerprint = fingerprint(input);
    const choice = timeChoice(input);
    const { id, changed, created } = this.db.transaction((tx) => {
      const { membership: actor } = this.access(accountId, communityId);
      const original = this.originalProposal(tx, actor, operationKey, originalFingerprint);
      if (original) return { id: original, changed: false, created: false };
      const now = new Date();
      const id = this.insertProposal(tx, communityId, actor.id, operationKey, originalFingerprint, schedule(input, choice), now);
      return { id, changed: this.chat.roundupChanged(tx, communityId, now), created: true };
    }, { behavior: "immediate" });
    if (changed) this.chat.wake(communityId);
    if (created) this.wakeups.notify(communityId, "meetups", "home");
    return { id };
  }

  seriesProposalPreview(accountId: string, communityId: string, input: CreateMeetup, repeat: SeriesRepeat) {
    const { membership: actor } = this.access(accountId, communityId);
    const { startAt } = schedule(input, timeChoice(input));
    return seriesProposalReview(actor, input, repeat, startAt, new Date());
  }

  /** Recheck the review and save the first date with its creation receipt in the same transaction. */
  createSeries(accountId: string, communityId: string, operationKey: string, input: CreateMeetup, repeat: SeriesRepeat, revision: string) {
    const originalFingerprint = fingerprint({ input, repeat });
    const { id, changed, created } = this.db.transaction((tx) => {
      const { membership: actor } = this.access(accountId, communityId);
      const original = this.originalProposal(tx, actor, operationKey, originalFingerprint);
      if (original) return { id: original, changed: false, created: false };
      const now = new Date();
      const details = schedule(input, timeChoice(input));
      if (revision !== seriesProposalReview(actor, input, repeat, details.startAt, now).revision) {
        throw new ConflictException({ code: "MEETUP_SERIES_PREVIEW_STALE" });
      }
      const seriesId = randomUUID();
      tx.insert(meetupSeries).values({ id: seriesId, communityId, organizerId: actor.id, planningZone: details.planningZone }).run();
      const { title, description, mode, location, meetingUrl, arrivalNote } = details;
      tx.insert(meetupSeriesRule).values({
        communityId, seriesId, fromOrdinal: 0, localStart: input.localStart, durationMinutes: details.durationMinutes,
        ...seriesRuleRepeat(repeat, input.localStart),
        template: { title, description, mode, location, meetingUrl, arrivalNote },
      }).run();
      const id = this.insertProposal(tx, communityId, actor.id, operationKey, originalFingerprint, details, now, { seriesId, seriesOrdinal: 0 });
      return { id, changed: this.chat.roundupChanged(tx, communityId, now), created: true };
    }, { behavior: "immediate" });
    if (changed) this.chat.wake(communityId);
    if (created) this.wakeups.notify(communityId, "meetups", "home");
    return { id };
  }

  createFromIdea(accountId: string, communityId: string, ideaId: string, operationKey: string, expectedVersion: number, input: CreateMeetup) {
    const proposalFingerprint = fingerprint({ ideaId, input });
    const { id, changed, created } = this.db.transaction((tx) => {
      const { membership: actor } = this.access(accountId, communityId);
      const original = this.originalProposal(tx, actor, operationKey, proposalFingerprint);
      const now = new Date();
      const id = this.ideas.conversion(tx, actor, ideaId, expectedVersion, () =>
        original ?? this.insertProposal(tx, communityId, actor.id, operationKey, proposalFingerprint, schedule(input, timeChoice(input)), now), now);
      if (original && original !== id) throw operationConflict();
      return { id, changed: this.chat.roundupChanged(tx, communityId, now), created: !original };
    }, { behavior: "immediate" });
    if (changed) this.chat.wake(communityId);
    if (created) this.wakeups.notify(communityId, "activity-ideas", "meetups", "home");
    return { id };
  }

  private originalProposal(tx: Transaction, actor: MeetupMember, operationKey: string, requestFingerprint: string) {
    const original = tx.select({ id: meetup.id, fingerprint: meetup.createFingerprint }).from(meetup).where(and(
      eq(meetup.communityId, actor.communityId), eq(meetup.organizerId, actor.id), eq(meetup.createOperationKey, operationKey),
    )).get();
    if (original && original.fingerprint !== requestFingerprint) throw operationConflict();
    return original?.id;
  }

  /** Inserts a Proposed Meetup inside the caller's transaction. Callers verify membership and retry protection. */
  insertProposal(
    tx: Transaction, communityId: string, organizerId: string, operationKey: string, createFingerprint: string,
    details: ProposalDetails, now: Date, seriesDate?: { seriesId: string; seriesOrdinal: number },
  ) {
    if (details.startAt <= now) throw inputError("localStart", "Choose a future start time.");
    const id = randomUUID();
    tx.insert(meetup).values({
      ...details, ...seriesDate, id, communityId, organizerId, createOperationKey: operationKey, createFingerprint, createdAt: now, updatedAt: now,
    }).run();
    this.alert(tx, { communityId, id, actorId: organizerId, now, kind: "proposed" });
    return id;
  }

  change(accountId: string, communityId: string, targetId: string, operationKey: string, change: Change, dashboard?: { sessionId: string; claim: string }) {
    const currentFingerprint = fingerprint(change);
    const choice = change.action === "edit" ? timeChoice(change.input) : undefined;
    const target = parseProjectedMeetupDate(targetId);
    const result = this.db.transaction((tx) => {
      const { membership: actor, community: group } = this.access(accountId, communityId);
      const now = new Date();
      if (dashboard) this.dashboardRow(tx, { ...actor, community: group }, targetId, dashboard, now);
      const saved = target ? savedMeetupSeriesDate(tx, communityId, target) : undefined;
      const row = target ? saved ?? useMeetupSeriesDate(tx, communityId, target, now) : this.find(tx, communityId, targetId);
      const { id } = row;
      const receipt = { communityId, meetupId: id, memberId: actor.id, operationKey };
      const previous = tx.select({ fingerprint: meetupMutation.fingerprint }).from(meetupMutation).where(and(
        eq(meetupMutation.communityId, receipt.communityId), eq(meetupMutation.meetupId, receipt.meetupId),
        eq(meetupMutation.memberId, receipt.memberId), eq(meetupMutation.operationKey, receipt.operationKey),
      )).get();
      if (previous) {
        if (previous.fingerprint !== currentFingerprint) throw operationConflict();
        return { id, changed: false, pending: false, replayed: true };
      }
      if (target && saved) useMeetupSeriesDate(tx, communityId, target, now, saved);
      const allowed = permissions(row, actor, now);
      let notice = { changed: false, pending: false };
      // A reschedule or cancellation ends earlier replies, so their attendance notices go with them, except for a Yes that carries over.
      let withdrawn = false;
      let pending = false;
      let cancelled = false;
      let changedMeetups = [row];
      if (change.action === "rsvp") {
        if (row.proposalRevision !== change.input.proposalRevision) throw stale();
        if (!allowed.canRsvp) throw unavailable();
        const previous = tx.select({ answer: meetupRsvp.answer }).from(meetupRsvp).where(and(
          eq(meetupRsvp.communityId, communityId), eq(meetupRsvp.meetupId, id),
          eq(meetupRsvp.proposalRevision, change.input.proposalRevision), eq(meetupRsvp.memberId, actor.id),
        )).get();
        this.recordRsvp(tx, row, actor.id, change.input);
        if (previous?.answer === "yes" && change.input.answer !== "yes") endWelcome(tx, row, actor.id);
        // A Yes becomes an attendance notice after a short delay; leaving Yes withdraws it. Same transaction as the RSVP.
        notice = this.attendance.settle(tx, {
          communityId, meetupId: id, memberId: actor.id, proposalRevision: change.input.proposalRevision,
          previousAnswer: previous?.answer ?? null, answer: change.input.answer,
        }, now);
        const answerChanged = (previous?.answer ?? null) !== change.input.answer;
        if (answerChanged && this.chat.meetupRepliesChanged(tx, communityId, id)) notice.changed = true;
        this.alert(tx, { communityId, id, actorId: actor.id, now, kind: "reply", answerChanged });
      } else {
        if (row.version !== (change.action === "series-edit" ? change.input.edit.expectedVersion : change.input.expectedVersion)) throw stale();
        const rowScope = and(eq(meetup.communityId, communityId), eq(meetup.id, id));
        const version = { version: row.version + 1, updatedAt: now };
        if (change.action === "edit") {
          const details = schedule(change.input, choice);
          this.validateDateEdit(tx, actor, row, details, now);
          const moved = row.startAt.getTime() !== details.startAt.getTime();
          if (moved && row.seriesId !== null) {
            const series = loadMeetupSeriesSchedule(tx, communityId, row.seriesId);
            if (series) planSeriesEdit(tx, series, row, { scope: "one", edit: change.input }, details, now);
          }
          ({ withdrawn, pending } = this.editDate(tx, actor, row, details, now));
          if (row.seriesId !== null && moved) refillMeetupSeries(tx, communityId, row.seriesId, now);
        } else if (change.action === "series-edit") {
          const { revision, ...input } = change.input;
          const review = this.seriesEditPlan(tx, actor, row, input, now);
          if (review.revision !== revision) throw stale();
          for (const rule of review.changedRules) {
            tx.insert(meetupSeriesRule).values(rule).onConflictDoUpdate({
              target: [meetupSeriesRule.communityId, meetupSeriesRule.seriesId, meetupSeriesRule.fromOrdinal],
              set: { localStart: rule.localStart, monthlyWeekday: rule.monthlyWeekday, monthlyPosition: rule.monthlyPosition,
                durationMinutes: rule.durationMinutes, endDate: rule.endDate, template: rule.template },
            }).run();
          }
          changedMeetups = review.writes.map(({ row }) => row);
          for (const entry of review.writes) {
            if (entry.details) {
              const edited = this.editDate(tx, actor, entry.row, entry.details, now);
              withdrawn = edited.withdrawn || withdrawn;
              pending = edited.pending || pending;
            } else {
              withdrawn = this.cancelDate(tx, actor, entry.row, now) || withdrawn;
              cancelled = true;
            }
          }
          refillMeetupSeries(tx, communityId, review.schedule.id, now);
        } else if (change.action === "confirm") {
          if (!allowed.canConfirm) throw unavailable();
          tx.update(meetup).set({ ...version, status: "confirmed" }).where(rowScope).run();
          this.alert(tx, { communityId, id, actorId: actor.id, now, kind: "confirmed" });
        } else {
          if (!allowed.canCancel) throw unavailable();
          if ("scope" in change.input) {
            if (!allowed.canCancelFollowing) throw unavailable();
            const review = this.followingCancellation(tx, row, now);
            if (review.revision !== change.input.revision) throw stale();
            tx.update(meetupSeries).set({ stopBeforeOrdinal: review.stopBeforeOrdinal }).where(and(
              eq(meetupSeries.communityId, communityId), eq(meetupSeries.id, review.seriesId),
            )).run();
            changedMeetups = review.saved;
          }
          for (const date of changedMeetups) withdrawn = this.cancelDate(tx, actor, date, now) || withdrawn;
          if (row.seriesId !== null) refillMeetupSeries(tx, communityId, row.seriesId, now);
        }
      }
      tx.insert(meetupMutation).values({ ...receipt, fingerprint: currentFingerprint }).run();
      if (change.action === "rsvp") return { id, ...notice, replayed: false };
      let changed = withdrawn;
      for (const date of changedMeetups) changed = this.chat.meetupChanged(tx, communityId, date.id, now) || changed;
      return { id, changed, pending, cancelled, replayed: false };
    }, { behavior: "immediate" });
    if (result.changed) this.chat.wake(communityId);
    if (result.pending) this.attendance.arm();
    if (!result.replayed) this.wakeups.notify(communityId, "meetups", "home");
    if (change.action === "cancel" || result.cancelled) void this.photos.sweep();
    return { id: result.id };
  }

  private validateDateEdit(tx: Transaction, actor: MeetupMember, row: DateRow, details: ProposalDetails, now: Date) {
    const allowed = permissions(row, actor, now);
    if (!allowed.canEdit) throw unavailable();
    const update = describeUpdate(row, details);
    if (!update) return;
    if (update.fields.some((field) => field === "start" || field === "planning-zone" || field === "duration")
      && "createdAt" in row && hasFeedback(tx, row)) {
      throw inputError("localStart", "This meetup has private feedback, so its time can’t change. Use Meet again to plan another meetup.");
    }
    if (!allowed.canReschedule) throw unavailable();
    if (details.startAt <= now) throw inputError("localStart", "Choose a future start time.");
  }

  private editDate(tx: Transaction, actor: MeetupMember, row: MeetupRow, details: ProposalDetails, now: Date) {
    const { communityId, id } = row;
    const version = { version: row.version + 1, updatedAt: now };
    const rowScope = and(eq(meetup.communityId, communityId), eq(meetup.id, id));
    const update = describeUpdate(row, details);
    // An arrival note alone is a notice-only change: replies, status and attendance notices stay.
    const needsFreshReplies = update?.fields.some((field) => field !== "arrival-note");
    const carried = carriedReplies(tx, row, details);
    const carriedIds = carried.map(({ memberId }) => memberId);
    if (update) this.recordNotices(tx, row, update, version, carriedIds);
    let withdrawn = false;
    if (needsFreshReplies) {
      endWelcome(tx, row);
      expireMeetupTimeSuggestions(tx, communityId, id);
      withdrawn = this.attendance.withdrawAll(tx, communityId, id, now, carriedIds);
      saveCarriedReplies(tx, row, carried);
      tx.update(meetup).set({ ...details, ...version, proposalRevision: row.proposalRevision + 1, status: "proposed" }).where(rowScope).run();
    } else {
      const { title, description, arrivalNote } = details;
      tx.update(meetup).set({ title, description, arrivalNote, ...version }).where(rowScope).run();
    }
    if (update || row.title !== details.title || row.description !== details.description) {
      this.alert(tx, { communityId, id, actorId: actor.id, now, kind: "updated", previousProposalRevision: row.proposalRevision });
    }
    return { withdrawn, pending: carried.some(({ chatNoticeDueAt }) => chatNoticeDueAt !== null) };
  }

  private cancelDate(tx: Transaction, actor: MeetupMember, row: MeetupRow, now: Date) {
    const { communityId, id } = row;
    const version = { version: row.version + 1, updatedAt: now };
    endWelcome(tx, row);
    expireMeetupTimeSuggestions(tx, communityId, id);
    this.photos.withdraw(tx, communityId, id, now);
    this.recordNotices(tx, row, { kind: "cancelled" }, version);
    const withdrawn = this.attendance.withdrawAll(tx, communityId, id, now);
    if (actor.id !== row.organizerId) recordCommunityActivity(tx, {
      communityId, actorId: actor.id, subjectId: row.organizerId, kind: "meetup-cancelled",
    }, now);
    tx.update(meetup).set({ ...version, status: "cancelled" }).where(and(eq(meetup.communityId, communityId), eq(meetup.id, id))).run();
    this.alert(tx, { communityId, id, actorId: actor.id, now, kind: "cancelled", previousProposalRevision: row.proposalRevision });
    return withdrawn;
  }

  updateWelcome(accountId: string, communityId: string, id: string, operationKey: string, input: ChangeMeetupWelcome) {
    const currentFingerprint = fingerprint({ welcome: input });
    const audience = this.db.transaction((tx) => {
      const { membership: actor } = this.access(accountId, communityId);
      const row = this.find(tx, communityId, id);
      const receipt = { communityId, meetupId: id, memberId: actor.id, operationKey };
      const previous = tx.select({ fingerprint: meetupMutation.fingerprint }).from(meetupMutation).where(and(
        eq(meetupMutation.communityId, communityId), eq(meetupMutation.meetupId, id),
        eq(meetupMutation.memberId, actor.id), eq(meetupMutation.operationKey, operationKey),
      )).get();
      if (previous) {
        if (previous.fingerprint !== currentFingerprint) throw operationConflict();
        return [];
      }
      if (input.proposalRevision !== row.proposalRevision) throw stale();
      const changed = changeWelcome(tx, this.visibility, row, actor.id, input, new Date());
      if (!changed) throw unavailable();
      tx.insert(meetupMutation).values({ ...receipt, fingerprint: currentFingerprint }).run();
      return changed;
    }, { behavior: "immediate" });
    this.wakeups.notifyMembers(communityId, audience, "meetups");
    return { id };
  }

  saveTimeSuggestion(accountId: string, communityId: string, targetId: string, operationKey: string, input: SaveMeetupTimeSuggestion) {
    const currentFingerprint = fingerprint({ timeSuggestion: input });
    const target = parseProjectedMeetupDate(targetId);
    const id = this.db.transaction((tx) => {
      const { membership: actor } = this.access(accountId, communityId);
      const now = new Date();
      const saved = target ? savedMeetupSeriesDate(tx, communityId, target) : undefined;
      const row = target ? saved ?? useMeetupSeriesDate(tx, communityId, target, now) : this.find(tx, communityId, targetId);
      const { id } = row;
      const receipt = { communityId, meetupId: id, memberId: actor.id, operationKey };
      const previous = tx.select({ fingerprint: meetupMutation.fingerprint }).from(meetupMutation).where(and(
        eq(meetupMutation.communityId, communityId), eq(meetupMutation.meetupId, id),
        eq(meetupMutation.memberId, actor.id), eq(meetupMutation.operationKey, operationKey),
      )).get();
      if (previous) {
        if (previous.fingerprint !== currentFingerprint) throw operationConflict();
        return id;
      }
      if (target && saved) useMeetupSeriesDate(tx, communityId, target, now, saved);
      if (input.proposalRevision !== row.proposalRevision) throw stale();
      const current = memberTimeSuggestion(tx, row, actor.id);
      if (input.action === "withdraw") {
        if (!timeSuggestionsOpen(row, now) || actor.id === row.organizerId) throw unavailable();
        if (!current || current.startAt === null) {
          if (current && input.expectedVersion !== current.version) throw stale();
          throw unavailable();
        }
        if (input.expectedVersion !== current.version) throw stale();
        tx.update(meetupTimeSuggestion).set({ startAt: null, version: current.version + 1 }).where(and(
          eq(meetupTimeSuggestion.communityId, communityId), eq(meetupTimeSuggestion.meetupId, id),
          eq(meetupTimeSuggestion.proposalRevision, row.proposalRevision), eq(meetupTimeSuggestion.memberId, actor.id),
        )).run();
      } else {
        if (!canWriteTimeSuggestion(tx, this.visibility, row, actor.id, now)) throw unavailable();
        if (input.expectedVersion !== (current?.version ?? 0)) throw stale();
        const choice = timeChoice({ localStart: input.localStart, planningZone: row.planningZone, utcOffsetMinutes: input.utcOffsetMinutes });
        if (!choice) throw inputError("localStart", "Choose an existing date and time for this planning zone.");
        const startAt = new Date(choice.startAt);
        if (startAt <= now) throw inputError("localStart", "Choose a future start time.");
        if (startAt.getTime() === row.startAt.getTime()) throw inputError("localStart", "Choose a different date or start time.");
        if (current) {
          tx.update(meetupTimeSuggestion).set({ startAt, version: current.version + 1 }).where(and(
            eq(meetupTimeSuggestion.communityId, communityId), eq(meetupTimeSuggestion.meetupId, id),
            eq(meetupTimeSuggestion.proposalRevision, row.proposalRevision), eq(meetupTimeSuggestion.memberId, actor.id),
          )).run();
        } else {
          tx.insert(meetupTimeSuggestion).values({
            communityId, meetupId: id, proposalRevision: row.proposalRevision, memberId: actor.id, startAt, version: 1,
          }).run();
        }
      }
      tx.insert(meetupMutation).values({ ...receipt, fingerprint: currentFingerprint }).run();
      // Private suggestions never emit broadcasts, alerts, chat messages, or reply-linked wakeups.
      return id;
    }, { behavior: "immediate" });
    return { id };
  }

  saveFeedback(accountId: string, communityId: string, id: string, operationKey: string, input: SaveMeetupFeedback) {
    const currentFingerprint = fingerprint(input);
    const audience = this.db.transaction((tx) => {
      const { membership: actor } = this.access(accountId, communityId, "meetup-feedback");
      const row = this.find(tx, communityId, id);
      const receipt = { communityId, meetupId: id, memberId: actor.id, operationKey };
      const previous = tx.select({ fingerprint: meetupMutation.fingerprint }).from(meetupMutation).where(and(
        eq(meetupMutation.communityId, communityId), eq(meetupMutation.meetupId, id),
        eq(meetupMutation.memberId, actor.id), eq(meetupMutation.operationKey, operationKey),
      )).get();
      if (previous) {
        if (previous.fingerprint !== currentFingerprint) throw operationConflict();
        return [];
      }
      const now = new Date();
      const note = feedbackNote(tx, row, actor.id);
      // Deleting needs only an existing note, so a blocked or departed member can still remove what they wrote.
      if (input.body === null ? !note : !canWriteFeedback(tx, this.visibility, row, actor.id, now)) throw unavailable();
      if (input.expectedVersion !== (note?.version ?? 0)) throw stale();
      const scope = and(
        eq(meetupFeedback.communityId, communityId), eq(meetupFeedback.meetupId, id), eq(meetupFeedback.authorId, actor.id),
      );
      if (input.body === null) tx.delete(meetupFeedback).where(scope).run();
      else if (note) tx.update(meetupFeedback).set({ body: input.body, version: note.version + 1, updatedAt: now }).where(scope).run();
      else tx.insert(meetupFeedback).values({
        communityId, meetupId: id, authorId: actor.id, body: input.body, version: 1, createdAt: now, updatedAt: now,
      }).run();
      tx.insert(meetupMutation).values({ ...receipt, fingerprint: currentFingerprint }).run();
      // An organizer who cannot see the author never sees the note, so they are not told that it changed either.
      const readers = this.visibility.visibleIds(tx, { communityId, viewerId: row.organizerId, subjectIds: [actor.id] });
      return readers.has(actor.id) ? [actor.id, row.organizerId] : [actor.id];
    }, { behavior: "immediate" });
    this.wakeups.notifyMembers(communityId, audience, "meetups");
    return { id };
  }

  saveTimeSuggestion(accountId: string, communityId: string, targetId: string, operationKey: string, input: SaveMeetupTimeSuggestion) {
    const currentFingerprint = fingerprint({ timeSuggestion: input });
    const target = parseProjectedMeetupDate(targetId);
    const id = this.db.transaction((tx) => {
      const { membership: actor } = this.access(accountId, communityId);
      const now = new Date();
      const saved = target ? savedMeetupSeriesDate(tx, communityId, target) : undefined;
      const row = target ? saved ?? useMeetupSeriesDate(tx, communityId, target, now) : this.find(tx, communityId, targetId);
      const { id } = row;
      const receipt = { communityId, meetupId: id, memberId: actor.id, operationKey };
      const previous = tx.select({ fingerprint: meetupMutation.fingerprint }).from(meetupMutation).where(and(
        eq(meetupMutation.communityId, communityId), eq(meetupMutation.meetupId, id),
        eq(meetupMutation.memberId, actor.id), eq(meetupMutation.operationKey, operationKey),
      )).get();
      if (previous) {
        if (previous.fingerprint !== currentFingerprint) throw operationConflict();
        return id;
      }
      if (target && saved) useMeetupSeriesDate(tx, communityId, target, now, saved);
      if (input.proposalRevision !== row.proposalRevision) throw stale();
      const current = memberTimeSuggestion(tx, row, actor.id);
      if (input.action === "withdraw") {
        if (!timeSuggestionsOpen(row, now) || actor.id === row.organizerId) throw unavailable();
        if (!current || current.startAt === null) {
          if (current && input.expectedVersion !== current.version) throw stale();
          throw unavailable();
        }
        if (input.expectedVersion !== current.version) throw stale();
        tx.update(meetupTimeSuggestion).set({ startAt: null, version: current.version + 1 }).where(and(
          eq(meetupTimeSuggestion.communityId, communityId), eq(meetupTimeSuggestion.meetupId, id),
          eq(meetupTimeSuggestion.proposalRevision, row.proposalRevision), eq(meetupTimeSuggestion.memberId, actor.id),
        )).run();
      } else {
        if (!canWriteTimeSuggestion(tx, this.visibility, row, actor.id, now)) throw unavailable();
        if (input.expectedVersion !== (current?.version ?? 0)) throw stale();
        const choice = timeChoice({ localStart: input.localStart, planningZone: row.planningZone, utcOffsetMinutes: input.utcOffsetMinutes });
        if (!choice) throw inputError("localStart", "Choose an existing date and time for this planning zone.");
        const startAt = new Date(choice.startAt);
        if (startAt <= now) throw inputError("localStart", "Choose a future start time.");
        if (startAt.getTime() === row.startAt.getTime()) throw inputError("localStart", "Choose a different date or start time.");
        if (current) {
          tx.update(meetupTimeSuggestion).set({ startAt, version: current.version + 1 }).where(and(
            eq(meetupTimeSuggestion.communityId, communityId), eq(meetupTimeSuggestion.meetupId, id),
            eq(meetupTimeSuggestion.proposalRevision, row.proposalRevision), eq(meetupTimeSuggestion.memberId, actor.id),
          )).run();
        } else {
          tx.insert(meetupTimeSuggestion).values({
            communityId, meetupId: id, proposalRevision: row.proposalRevision, memberId: actor.id, startAt, version: 1,
          }).run();
        }
      }
      tx.insert(meetupMutation).values({ ...receipt, fingerprint: currentFingerprint }).run();
      // Private suggestions never emit broadcasts, alerts, chat messages, or reply-linked wakeups.
      return id;
    }, { behavior: "immediate" });
    return { id };
  }

  private recordNotices(
    tx: Transaction, row: MeetupRow, change: MeetupNoticeChange, { version, updatedAt }: Pick<MeetupRow, "version" | "updatedAt">,
    carriedIds: readonly string[] = [],
  ) {
    // Preserve an unseen notice through suspension. MembershipGuard checks access at delivery and dismissal.
    const recipients = tx.select({ memberId: membership.id }).from(membership)
      .leftJoin(meetupRsvp, and(
        eq(meetupRsvp.communityId, membership.communityId), eq(meetupRsvp.memberId, membership.id),
        eq(meetupRsvp.meetupId, row.id), eq(meetupRsvp.proposalRevision, row.proposalRevision),
      )).leftJoin(meetupChangeNotice, and(
        eq(meetupChangeNotice.communityId, membership.communityId), eq(meetupChangeNotice.memberId, membership.id),
        eq(meetupChangeNotice.meetupId, row.id), unseenNotice(updatedAt),
      )).where(and(
        eq(membership.communityId, row.communityId),
        or(inArray(meetupRsvp.answer, ["yes", "maybe"]), isNotNull(meetupChangeNotice.memberId)),
      )).all();
    const carried = new Set(carriedIds);
    for (const { memberId } of recipients) {
      const values = {
        version, changedAt: updatedAt, dismissedAt: null,
        change: change.kind === "updated" && carried.has(memberId) ? { ...change, replyCarried: true } : change,
      };
      tx.insert(meetupChangeNotice).values({ ...values, communityId: row.communityId, meetupId: row.id, memberId })
        .onConflictDoUpdate({ target: [meetupChangeNotice.communityId, meetupChangeNotice.meetupId, meetupChangeNotice.memberId], set: values })
        .run();
    }
  }

  private recordRsvp(tx: Transaction, row: MeetupRow, memberId: string, input: MeetupRsvp) {
    const { answer, expectedRsvpVersion, proposalRevision } = input;
    const scope = { communityId: row.communityId, meetupId: row.id, memberId, proposalRevision };
    const condition = and(
      eq(meetupRsvp.communityId, scope.communityId), eq(meetupRsvp.meetupId, scope.meetupId),
      eq(meetupRsvp.proposalRevision, proposalRevision), eq(meetupRsvp.memberId, memberId),
    );
    const current = tx.select({ version: meetupRsvp.version }).from(meetupRsvp).where(condition).get();
    if (expectedRsvpVersion !== (current?.version ?? 0)) throw stale();
    let participationMode = input.participationMode;
    if (answer === "yes" || answer === "maybe") {
      if (row.mode === "hybrid") {
        if (!participationMode) throw inputError("participationMode", "Choose in-person or online attendance.");
      } else {
        if (participationMode && participationMode !== row.mode) {
          throw inputError("participationMode", "Use the meetup’s participation mode.");
        }
        participationMode = row.mode;
      }
    }
    const declineReason = answer === "no" ? input.declineReason : null;
    if (declineReason === "place" && row.mode === "online") {
      throw inputError("declineReason", "Online meetups have no place to change.");
    }
    const values = { answer, participationMode, declineReason, version: expectedRsvpVersion + 1 };
    // A cleared response keeps its version so a stale first reply cannot be applied a second time.
    if (current) tx.update(meetupRsvp).set(values).where(condition).run();
    else tx.insert(meetupRsvp).values({ ...scope, ...values }).run();
  }

  private find(tx: Pick<Database, "select">, communityId: string, id: string) {
    const row = tx.select().from(meetup).where(and(eq(meetup.communityId, communityId), eq(meetup.id, id))).get();
    if (!row) throw new NotFoundException({ code: "MEETUP_NOT_FOUND" });
    return row;
  }
}
