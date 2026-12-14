import { Body, ConflictException, Controller, Get, Inject, Injectable, Param, Put, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { and, asc, eq, gt, gte, inArray, isNull, lt, lte, or } from "drizzle-orm";
import { defaultRoundupHour, saveDailyRoundupSchema } from "#contracts/daily-roundup";
import type { DailyRoundupNotice, DailyRoundupSettings, SaveDailyRoundup } from "#contracts/daily-roundup";
import { meetupTimeOptions } from "#contracts/meetup";
import { activityIdea, meetup, quickInvite, visibleQuickInvites } from "#meetups/api";
import { activeCommunityMember, DATABASE, MembershipGuard, platformAccount, ScheduledPosts, SessionGuard, validation } from "#platform/api";
import type { Database, MemberVisibility } from "#platform/api";
import { membership, user } from "#platform/api/schema";
import { recordDailyRoundup } from "./chat-notices.js";
import { recordChatChange } from "./feed-changes.js";
import { dayMs, firstMatchingInstant, hourMs, localDayEnd, scheduledCommunityDays } from "./local-chat-day.js";
import { chatDailyRoundupSettings, chatMessage } from "./schema.js";
import type { StoredDailyRoundup } from "./schema.js";

type Reader = Pick<Database, "select">;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type RoundupDay = Pick<DailyRoundupNotice, "date" | "timeZone" | "endsAt">;

function settings(db: Reader, communityId: string): DailyRoundupSettings {
  return db.select({ hour: chatDailyRoundupSettings.hour, revision: chatDailyRoundupSettings.revision })
    .from(chatDailyRoundupSettings).where(eq(chatDailyRoundupSettings.communityId, communityId)).get()
    ?? { hour: defaultRoundupHour, revision: 0 };
}

function scheduledHour(day: string, timeZone: string, hour: number, start: Date, end: Date) {
  const local = day + "T" + String(hour).padStart(2, "0") + ":00";
  const [first] = meetupTimeOptions(local, timeZone);
  if (first) return new Date(first.startAt);
  // The requested wall hour fell in a clock gap. Use the first real time after the gap, even for half-hour changes.
  const formatter = new Intl.DateTimeFormat("en", { timeZone, hour: "numeric", hourCycle: "h23" });
  return firstMatchingInstant(start.getTime() - 1, end.getTime(),
    (instant) => Number(formatter.format(instant)) >= hour);
}

function* roundupDays(db: Reader, now: Date) {
  for (const local of scheduledCommunityDays(db, "daily-roundup", now)) {
    const { communityId, day, formatter, timeZone } = local;
    const end = localDayEnd(formatter, day, now);
    const posted = db.select({ id: chatMessage.id }).from(chatMessage)
      .where(and(eq(chatMessage.communityId, communityId), eq(chatMessage.dailyRoundupDay, day))).get();
    const start = firstMatchingInstant(now.getTime() - 36 * hourMs, now.getTime(), (instant) => formatter.format(instant) >= day);
    const due = posted ? end : scheduledHour(day, timeZone, settings(db, communityId).hour, start, end);
    yield { ...local, due, end };
  }
}

function agenda(db: Reader, communityId: string, day: RoundupDay, now: Date, previous?: StoredDailyRoundup): StoredDailyRoundup {
  const end = new Date(day.endsAt);
  const formatter = new Intl.DateTimeFormat("en-CA", { timeZone: day.timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  const start = firstMatchingInstant(end.getTime() - 36 * hourMs, end.getTime() - 1, (instant) => formatter.format(instant) >= day.date);
  const meetups = db.select({ id: meetup.id, title: meetup.title, startAt: meetup.startAt, location: meetup.location, mode: meetup.mode, status: meetup.status })
    .from(meetup).where(and(eq(meetup.communityId, communityId), gte(meetup.startAt, start), lt(meetup.startAt, end),
      inArray(meetup.status, ["proposed", "confirmed"]))).orderBy(asc(meetup.startAt), asc(meetup.id)).all()
    .flatMap(({ mode, startAt, status, location, ...row }) => status === "cancelled" ? [] : [{
      ...row, status, startAt: startAt.toISOString(), location: mode === "online" ? "Online" : location,
    }]);
  // Add only active invites. When an invite starts, retain the title and time already recorded for that day.
  const earlierInvites = previous?.quickInvites.map(({ id }) => id) ?? [];
  const quickInvites = db.select({ id: quickInvite.id, title: quickInvite.title, startAt: quickInvite.startAt, version: quickInvite.version })
    .from(quickInvite)
    .innerJoin(membership, and(eq(membership.communityId, quickInvite.communityId), eq(membership.id, quickInvite.organizerId)))
    .innerJoin(user, eq(user.id, membership.accountId))
    .where(and(eq(quickInvite.communityId, communityId), gte(quickInvite.startAt, start), lt(quickInvite.startAt, end),
      isNull(quickInvite.cancelledAt), activeCommunityMember(),
      or(gt(quickInvite.startAt, now), inArray(quickInvite.id, earlierInvites))))
    .orderBy(asc(quickInvite.startAt), asc(quickInvite.id)).all()
    .map(({ startAt, ...invite }) => ({ ...invite, startAt: startAt.toISOString() }));
  // Spotlight an open idea that stays open through this day's boundary unless a member closes or converts it.
  const ideas = db.select({ id: activityIdea.id, title: activityIdea.title }).from(activityIdea)
    .innerJoin(membership, and(eq(membership.communityId, activityIdea.communityId), eq(membership.id, activityIdea.authorId)))
    .innerJoin(user, eq(user.id, membership.accountId))
    .where(and(eq(activityIdea.communityId, communityId), isNull(activityIdea.closedAt), gte(activityIdea.expiresAt, end), activeCommunityMember()))
    .orderBy(asc(activityIdea.createdAt), asc(activityIdea.id)).all();
  const ordinal = Date.parse(day.date) / dayMs;
  return { kind: "daily-roundup", date: day.date, timeZone: day.timeZone, endsAt: day.endsAt, meetups, quickInvites,
    idea: ideas.length ? ideas[((ordinal % ideas.length) + ideas.length) % ideas.length] ?? null : null };
}

/**
 * Persist changes with the source write. After the original local midnight, the saved agenda is never recomputed,
 * including when the server was down at midnight or the community changed its time zone.
 */
export function refreshDailyRoundup(tx: Transaction, communityId: string, now: Date) {
  const cards = tx.select().from(chatMessage).where(and(eq(chatMessage.communityId, communityId),
    lte(chatMessage.createdAt, now), gt(chatMessage.dailyRoundupEndsAt, now))).all();
  let changed = false;
  for (const card of cards) {
    if (!card.dailyRoundup) continue;
    const next = agenda(tx, communityId, card.dailyRoundup, now, card.dailyRoundup);
    if (JSON.stringify(card.dailyRoundup) === JSON.stringify(next)) continue;
    const version = card.version + 1;
    tx.update(chatMessage).set({ dailyRoundup: next, version, updatedAt: now }).where(eq(chatMessage.id, card.id)).run();
    recordChatChange(tx, { communityId, feed: "community", kind: "meetup-updated", messageId: card.id, messageVersion: version });
    changed = true;
  }
  return changed;
}

/** Archived wording stays fixed. Source access still follows the Idea and Quick Invite detail pages. */
export function visibleRoundup(db: Reader, visibility: MemberVisibility, communityId: string, viewerId: string, roundup: StoredDailyRoundup): DailyRoundupNotice {
  const idea = roundup.idea && db.select({ authorId: activityIdea.authorId }).from(activityIdea)
    .where(and(eq(activityIdea.communityId, communityId), eq(activityIdea.id, roundup.idea.id))).get();
  const ideaVisible = idea && visibility.visibleIds(db, { communityId, viewerId, subjectIds: [idea.authorId] }).has(idea.authorId);
  const invites = roundup.quickInvites.length ? db.select().from(quickInvite)
    .where(and(eq(quickInvite.communityId, communityId), inArray(quickInvite.id, roundup.quickInvites.map(({ id }) => id)),
      isNull(quickInvite.cancelledAt))).all() : [];
  const visible = new Map(visibleQuickInvites(db, visibility, communityId, viewerId, invites).map((invite) => [invite.id, invite]));
  const now = Date.now();
  const quickInvites = roundup.quickInvites.flatMap(({ id, title, startAt }) => {
    const source = visible.get(id);
    if (!source) return [];
    const active = now < Date.parse(startAt) && now < source.startAt.getTime() && now < Date.parse(roundup.endsAt);
    // Quick Invite locations are live details and are never written into the archived roundup.
    return [{ id, title, startAt, mode: active ? source.mode : null, place: active ? source.place : null, address: active ? source.address : null }];
  });
  return { ...roundup, idea: ideaVisible ? roundup.idea : null, quickInvites };
}

@Injectable()
export class DailyRoundup {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(MembershipGuard) private readonly memberships: MembershipGuard,
    @Inject(ScheduledPosts) private readonly scheduled: ScheduledPosts,
  ) {
    scheduled.register({
      name: "daily-roundup",
      nextDueAt: (db) => this.nextDueAt(db, new Date()),
      publishDue: (tx, now) => this.publishDue(tx, now),
    });
  }

  settings(accountId: string, communityId: string) {
    this.memberships.require(accountId, communityId, "owner");
    return settings(this.db, communityId);
  }

  save(accountId: string, communityId: string, { hour, expectedRevision }: SaveDailyRoundup) {
    const saved = this.db.transaction((tx) => {
      this.memberships.require(accountId, communityId, "owner");
      const current = settings(tx, communityId);
      if (hour === current.hour) return current;
      if (current.revision !== expectedRevision) throw new ConflictException({ code: "COMMUNITY_SETTINGS_CONFLICT" });
      const next = { hour, revision: current.revision + 1 };
      tx.insert(chatDailyRoundupSettings).values({ communityId, ...next })
        .onConflictDoUpdate({ target: chatDailyRoundupSettings.communityId, set: next }).run();
      return next;
    }, { behavior: "immediate" });
    this.scheduled.arm();
    return saved;
  }

  private nextDueAt(db: Reader, now: Date) {
    let next: Date | undefined;
    for (const { due } of roundupDays(db, now)) if (!next || due < next) next = due;
    return next;
  }

  private *publishDue(tx: Transaction, now: Date) {
    for (const { communityId, ownerId, day, timeZone, end, due } of roundupDays(tx, now)) {
      if (due > now || due >= end) continue;
      const roundup = agenda(tx, communityId, { date: day, timeZone, endsAt: end.toISOString() }, now);
      recordDailyRoundup(tx, communityId, ownerId, roundup, now);
      yield communityId;
    }
  }
}

@Controller("api/communities/:id/chat/daily-roundup/settings")
@UseGuards(SessionGuard)
export class DailyRoundupSettingsController {
  constructor(@Inject(DailyRoundup) private readonly roundup: DailyRoundup) {}

  @Get()
  settings(@Req() request: Request, @Param("id") id: string) {
    return this.roundup.settings(platformAccount(request).id, id);
  }

  @Put()
  save(@Req() request: Request, @Param("id") id: string, @Body() body: unknown) {
    return this.roundup.save(platformAccount(request).id, id, validation(saveDailyRoundupSchema, body));
  }
}
