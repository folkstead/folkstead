import { randomUUID } from "node:crypto";
import { ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, count, eq, inArray, sql } from "drizzle-orm";
import { meetupBallotListLimit } from "#meetups/contracts";
import type {
  ConvertMeetupBallot, CreateMeetupBallot, MeetupBallotDetail, MeetupBallotList, MeetupBallotState, MeetupBallotSummary,
  MeetupBallotTransition, MeetupBallotVote, MeetupBallotWriteResult,
} from "#meetups/contracts";
import { meetupJoinDetailsSchema } from "#contracts/meetup";
import type { Database } from "#platform/api";
import { meetupBallot, meetupBallotMutation, meetupBallotOption, meetupBallotResponse, meetupBallotSelection } from "./schema.js";
import { fingerprint, inputError, MeetupsService, timeChoice } from "./meetups.service.js";
import { activeCommunityMember, CommunityWakeups, MembershipGuard, requireFeature, DATABASE, validation } from "#platform/api";
import { membership, user } from "#platform/api/schema";
import type { Transaction } from "./meetups.service.js";
import { MEETUP_CHAT } from "./meetup-chat.js";
import type { MeetupChat } from "./meetup-chat.js";
import { MEETUP_ALERTS } from "./meetup-alerts.js";
import type { MeetupAlerts } from "./meetup-alerts.js";

type BallotRow = typeof meetupBallot.$inferSelect;
type OptionRow = typeof meetupBallotOption.$inferSelect;
type BallotMember = typeof membership.$inferSelect;

type Change =
  | { action: "vote"; input: MeetupBallotVote }
  | { action: "cancel"; input: MeetupBallotTransition }
  | { action: "convert"; input: ConvertMeetupBallot };

function stale() {
  return new ConflictException({ code: "MEETUP_BALLOT_STALE", message: "Refresh the ballot and review the changes before trying again." });
}

function unavailable() {
  return new ConflictException({ code: "MEETUP_BALLOT_ACTION_UNAVAILABLE" });
}

function operationConflict() {
  return new ConflictException({ code: "MEETUP_BALLOT_OPERATION_CONFLICT" });
}

// Expiry is derived: the ballot is still open in storage but no option start remains in the future.
function stateOf(row: BallotRow, options: OptionRow[], now: Date): MeetupBallotState {
  if (row.status !== "open") return row.status;
  return options.some(({ startAt }) => startAt > now) ? "open" : "expired";
}

function permissions(row: BallotRow, actor: BallotMember, state: MeetupBallotState) {
  const organizer = row.organizerId === actor.id;
  const open = state === "open";
  return { canVote: open && !organizer, canConvert: open && organizer, canCancel: open && (organizer || actor.role === "owner") };
}

function projectOption({ id, startAt }: OptionRow, state: MeetupBallotState, now: Date) {
  return { id, startAt: startAt.toISOString(), votable: state === "open" && startAt > now };
}

function summaryFields(row: BallotRow, state: MeetupBallotState, organizerDisplayName: string | null) {
  return {
    id: row.id, title: row.title, mode: row.mode, state, durationMinutes: row.durationMinutes,
    planningZone: row.planningZone, organizerDisplayName,
  };
}

const organizerName = sql<string | null>`case when ${activeCommunityMember()} then ${membership.displayName} end`;

@Injectable()
export class MeetupBallotsService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(MembershipGuard) private readonly memberships: MembershipGuard,
    @Inject(MeetupsService) private readonly meetups: MeetupsService,
    @Inject(MEETUP_CHAT) private readonly chat: MeetupChat,
    @Inject(MEETUP_ALERTS) private readonly alert: MeetupAlerts,
    @Inject(CommunityWakeups) private readonly wakeups: CommunityWakeups,
  ) {}

  // The active member and the community's row, once find-a-time is on there.
  private access(accountId: string, communityId: string) {
    const access = this.memberships.require(accountId, communityId);
    requireFeature(access.community, "find-a-time");
    return access;
  }

  list(accountId: string, communityId: string): MeetupBallotList {
    return this.db.transaction((tx) => {
      const { membership: actor } = this.access(accountId, communityId);
      const now = new Date();
      const nextStart = sql<number | null>`(select min(${meetupBallotOption.startAt}) from ${meetupBallotOption}
        where ${meetupBallotOption.communityId} = ${meetupBallot.communityId} and ${meetupBallotOption.ballotId} = ${meetupBallot.id}
        and ${meetupBallotOption.startAt} > ${now.getTime()})`;
      const rows = tx.select({ row: meetupBallot, organizerDisplayName: organizerName }).from(meetupBallot)
        .leftJoin(membership, and(eq(meetupBallot.organizerId, membership.id), eq(meetupBallot.communityId, membership.communityId)))
        .leftJoin(user, eq(membership.accountId, user.id))
        .where(and(eq(meetupBallot.communityId, communityId), eq(meetupBallot.status, "open"), sql`${nextStart} is not null`))
        .orderBy(asc(nextStart), asc(meetupBallot.id)).limit(meetupBallotListLimit).all();
      if (!rows.length) return { items: [] };
      const ballotIds = rows.map(({ row }) => row.id);
      const options = tx.select().from(meetupBallotOption)
        .where(and(eq(meetupBallotOption.communityId, communityId), inArray(meetupBallotOption.ballotId, ballotIds)))
        .orderBy(asc(meetupBallotOption.startAt), asc(meetupBallotOption.id)).all();
      const own = tx.select({ ballotId: meetupBallotSelection.ballotId, optionId: meetupBallotSelection.optionId })
        .from(meetupBallotSelection).where(and(
          eq(meetupBallotSelection.communityId, communityId), eq(meetupBallotSelection.memberId, actor.id),
          inArray(meetupBallotSelection.ballotId, ballotIds),
        )).all();
      const selected = new Set(own.map(({ optionId }) => optionId));
      const items = rows.map(({ row, organizerDisplayName }): MeetupBallotSummary => {
        const mine = options.filter(({ ballotId }) => ballotId === row.id);
        return {
          ...summaryFields(row, "open", organizerDisplayName),
          options: mine.map((option) => projectOption(option, "open", now)),
          ownOptionIds: mine.filter(({ id }) => selected.has(id)).map(({ id }) => id),
          canVote: permissions(row, actor, "open").canVote,
        };
      });
      return { items };
    });
  }

  detail(accountId: string, communityId: string, id: string): MeetupBallotDetail {
    return this.db.transaction((tx) => {
      const { membership: actor } = this.access(accountId, communityId);
      const row = this.find(tx, communityId, id);
      const now = new Date();
      const options = this.options(tx, communityId, id);
      const state = stateOf(row, options, now);
      const organizer = tx.select({ displayName: membership.displayName }).from(membership)
        .innerJoin(user, eq(user.id, membership.accountId))
        .where(and(eq(membership.communityId, communityId), eq(membership.id, row.organizerId), activeCommunityMember())).get();
      const own = tx.select({ version: meetupBallotResponse.version }).from(meetupBallotResponse).where(and(
        eq(meetupBallotResponse.communityId, communityId), eq(meetupBallotResponse.ballotId, id), eq(meetupBallotResponse.memberId, actor.id),
      )).get();
      const selected = new Set(tx.select({ optionId: meetupBallotSelection.optionId }).from(meetupBallotSelection).where(and(
        eq(meetupBallotSelection.communityId, communityId), eq(meetupBallotSelection.ballotId, id), eq(meetupBallotSelection.memberId, actor.id),
      )).all().map(({ optionId }) => optionId));
      // Totals are the organizer's only view of the responses. Only active members with active accounts count.
      const totals = row.organizerId === actor.id
        ? new Map(tx.select({ optionId: meetupBallotSelection.optionId, total: count() }).from(meetupBallotSelection)
          .innerJoin(membership, and(
            eq(meetupBallotSelection.communityId, membership.communityId), eq(meetupBallotSelection.memberId, membership.id),
          ))
          .innerJoin(user, eq(user.id, membership.accountId))
          .where(and(
            eq(meetupBallotSelection.communityId, communityId), eq(meetupBallotSelection.ballotId, id), activeCommunityMember(),
          )).groupBy(meetupBallotSelection.optionId).all().map(({ optionId, total }) => [optionId, total]))
        : undefined;
      return {
        ...summaryFields(row, state, organizer?.displayName ?? null),
        description: row.description,
        version: row.version,
        meetupId: row.meetupId,
        options: options.map((option) => ({ ...projectOption(option, state, now), total: totals ? totals.get(option.id) ?? 0 : null })),
        ownResponse: { optionIds: options.filter(({ id: optionId }) => selected.has(optionId)).map(({ id: optionId }) => optionId), version: own?.version ?? 0 },
        ...permissions(row, actor, state),
      };
    });
  }

  create(accountId: string, communityId: string, operationKey: string, input: CreateMeetupBallot): MeetupBallotWriteResult {
    const originalFingerprint = fingerprint(input);
    const choices = input.options.map((option) => timeChoice({ ...option, planningZone: input.planningZone }));
    const { created, ...result } = this.db.transaction((tx) => {
      const { membership: actor } = this.access(accountId, communityId);
      const original = tx.select({ id: meetupBallot.id, fingerprint: meetupBallot.createFingerprint, meetupId: meetupBallot.meetupId })
        .from(meetupBallot).where(and(
          eq(meetupBallot.communityId, communityId), eq(meetupBallot.organizerId, actor.id), eq(meetupBallot.createOperationKey, operationKey),
        )).get();
      if (original) {
        if (original.fingerprint !== originalFingerprint) throw operationConflict();
        return { id: original.id, meetupId: original.meetupId, created: false };
      }
      const starts = choices.map((choice, index) => {
        if (!choice) throw inputError("options", `Choose an existing date and time for option ${index + 1} in this planning zone.`);
        return new Date(choice.startAt);
      });
      const now = new Date();
      if (starts.some((startAt) => startAt <= now)) throw inputError("options", "Choose future start times.");
      if (new Set(starts.map((startAt) => startAt.getTime())).size !== starts.length) {
        throw inputError("options", "Choose a different time for each option.");
      }
      const id = randomUUID();
      const { title, description, planningZone, durationMinutes, mode } = input;
      tx.insert(meetupBallot).values({
        id, communityId, organizerId: actor.id, createOperationKey: operationKey, createFingerprint: originalFingerprint,
        title, description, planningZone, durationMinutes, mode, createdAt: now, updatedAt: now,
      }).run();
      tx.insert(meetupBallotOption).values(starts.map((startAt) => ({ id: randomUUID(), communityId, ballotId: id, startAt }))).run();
      this.alert(tx, { communityId, id, actorId: actor.id, now, kind: "ballot" });
      return { id, meetupId: null, created: true };
    }, { behavior: "immediate" });
    if (created) this.wakeups.notify(communityId, "meetups");
    return result;
  }

  change(accountId: string, communityId: string, id: string, operationKey: string, change: Change): MeetupBallotWriteResult {
    const currentFingerprint = fingerprint(change);
    const { meetupId, changed, replayed } = this.db.transaction((tx) => {
      const { membership: actor } = this.access(accountId, communityId);
      const row = this.find(tx, communityId, id);
      const receipt = { communityId, ballotId: id, memberId: actor.id, operationKey };
      const previous = tx.select({ fingerprint: meetupBallotMutation.fingerprint }).from(meetupBallotMutation).where(and(
        eq(meetupBallotMutation.communityId, receipt.communityId), eq(meetupBallotMutation.ballotId, receipt.ballotId),
        eq(meetupBallotMutation.memberId, receipt.memberId), eq(meetupBallotMutation.operationKey, receipt.operationKey),
      )).get();
      if (previous) {
        if (previous.fingerprint !== currentFingerprint) throw operationConflict();
        return { meetupId: row.meetupId, changed: false, replayed: true };
      }
      const now = new Date();
      const options = this.options(tx, communityId, id);
      const allowed = permissions(row, actor, stateOf(row, options, now));
      let meetupId = row.meetupId;
      if (change.action === "vote") {
        if (!allowed.canVote) throw unavailable();
        this.recordVote(tx, row, actor, options, change.input, now);
      } else {
        if (!(change.action === "cancel" ? allowed.canCancel : allowed.canConvert)) throw unavailable();
        if (row.version !== change.input.expectedVersion) throw stale();
        const version = { version: row.version + 1, updatedAt: now };
        const rowScope = and(eq(meetupBallot.communityId, communityId), eq(meetupBallot.id, id));
        if (change.action === "cancel") {
          tx.update(meetupBallot).set({ ...version, status: "cancelled" }).where(rowScope).run();
        } else {
          meetupId = this.createProposal(tx, row, options, change.input, now);
          tx.update(meetupBallot).set({ ...version, status: "converted", meetupId }).where(rowScope).run();
        }
      }
      tx.insert(meetupBallotMutation).values({ ...receipt, fingerprint: currentFingerprint }).run();
      return { meetupId, changed: change.action === "convert" && this.chat.roundupChanged(tx, communityId, now), replayed: false };
    }, { behavior: "immediate" });
    if (changed) this.chat.wake(communityId);
    if (!replayed) {
      // Home shows no ballots, only the Meetup a chosen time becomes.
      if (change.action === "convert") this.wakeups.notify(communityId, "meetups", "home");
      else this.wakeups.notify(communityId, "meetups");
    }
    return { id, meetupId };
  }

  private createProposal(tx: Transaction, row: BallotRow, options: OptionRow[], input: ConvertMeetupBallot, now: Date) {
    const join = validation(meetupJoinDetailsSchema, { mode: row.mode, location: input.location, meetingUrl: input.meetingUrl });
    const option = options.find(({ id }) => id === input.optionId);
    if (!option) throw inputError("optionId", "Choose a time from this ballot.");
    if (option.startAt <= now) throw unavailable();
    // The ballot id keys the Meetup, so a retried conversion can never create a second one.
    return this.meetups.insertProposal(tx, row.communityId, row.organizerId, row.id, fingerprint({ ballotId: row.id, ...input }), {
      title: row.title, description: row.description, startAt: option.startAt, planningZone: row.planningZone,
      durationMinutes: row.durationMinutes, mode: row.mode, location: join.location, meetingUrl: join.meetingUrl, arrivalNote: "",
    }, now);
  }

  private recordVote(tx: Transaction, row: BallotRow, actor: BallotMember, options: OptionRow[], input: MeetupBallotVote, now: Date) {
    const scope = { communityId: row.communityId, ballotId: row.id, memberId: actor.id };
    const condition = and(
      eq(meetupBallotResponse.communityId, scope.communityId), eq(meetupBallotResponse.ballotId, scope.ballotId),
      eq(meetupBallotResponse.memberId, scope.memberId),
    );
    const current = tx.select({ version: meetupBallotResponse.version }).from(meetupBallotResponse).where(condition).get();
    if (input.expectedVersion !== (current?.version ?? 0)) throw stale();
    const chosen = input.optionIds.map((optionId) => options.find(({ id }) => id === optionId));
    if (chosen.some((option) => !option)) throw inputError("optionIds", "Choose times from this ballot.");
    if (chosen.some((option) => option && option.startAt <= now)) throw unavailable();
    // A cleared response keeps its row so the version continues and a stale first save cannot be applied twice.
    if (current) tx.update(meetupBallotResponse).set({ version: current.version + 1 }).where(condition).run();
    else tx.insert(meetupBallotResponse).values({ ...scope, version: 1 }).run();
    tx.delete(meetupBallotSelection).where(and(
      eq(meetupBallotSelection.communityId, scope.communityId), eq(meetupBallotSelection.ballotId, scope.ballotId),
      eq(meetupBallotSelection.memberId, scope.memberId),
    )).run();
    if (input.optionIds.length) {
      tx.insert(meetupBallotSelection).values(input.optionIds.map((optionId) => ({ ...scope, optionId }))).run();
    }
  }

  private options(tx: Pick<Database, "select">, communityId: string, ballotId: string) {
    return tx.select().from(meetupBallotOption)
      .where(and(eq(meetupBallotOption.communityId, communityId), eq(meetupBallotOption.ballotId, ballotId)))
      .orderBy(asc(meetupBallotOption.startAt), asc(meetupBallotOption.id)).all();
  }

  private find(tx: Pick<Database, "select">, communityId: string, id: string) {
    const row = tx.select().from(meetupBallot).where(and(eq(meetupBallot.communityId, communityId), eq(meetupBallot.id, id))).get();
    if (!row) throw new NotFoundException({ code: "MEETUP_BALLOT_NOT_FOUND" });
    return row;
  }
}
