import { randomUUID } from "node:crypto";
import { and, eq, exists, gt, inArray, isNotNull, lte, ne } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { MeetupReminderMinutes } from "#contracts/notifications";
import { meetup, meetupBallotOption, meetupRsvp } from "#meetups/api";
import type { MeetupAlerts } from "#meetups/api";
import { activeCommunityMember } from "#platform/api";
import { membership, user } from "#platform/api/schema";
import { meetupPushEvent, pushDevice, pushJob } from "../db/schema/notifications.js";
import { eligibleMeetup, meetupCategoryFor } from "./meetup-alert-source.js";
import type { MeetupPushDevice, MeetupPushEvent } from "./meetup-alert-source.js";
import { activePushSession } from "./push-devices.js";
import type { PushFocus } from "./push-focus.js";
import { timingSuppresses } from "./push-timing.js";

type Tx = Parameters<MeetupAlerts>[0];
type Source = Pick<MeetupPushEvent, "communityId" | "meetupId" | "ballotId" | "actorId" | "proposalRevision" | "meetupVersion">;
type Audience = "members" | "responded" | "attending";
const hourMs = 3_600_000;
const groupWindowMs = 10_000;

export function retireMeetupEvents(tx: Tx, scope: SQL | undefined, now: Date) {
  tx.delete(pushJob).where(and(eq(pushJob.category, "meetup"), inArray(pushJob.messageId,
    tx.select({ id: meetupPushEvent.id }).from(meetupPushEvent).where(scope),
  ))).run();
  // A past-due reminder keeps its receipt until the start so an RSVP toggle cannot send it twice.
  tx.update(meetupPushEvent).set({ revoked: true }).where(and(scope,
    eq(meetupPushEvent.kind, "reminder"), lte(meetupPushEvent.dueAt, now))).run();
  tx.delete(meetupPushEvent).where(and(scope,
    ne(meetupPushEvent.kind, "reminder"))).run();
  tx.delete(meetupPushEvent).where(and(scope,
    eq(meetupPushEvent.kind, "reminder"), gt(meetupPushEvent.dueAt, now))).run();
}

function reminderDue(start: Date, minutes: MeetupReminderMinutes) {
  return new Date(start.getTime() - minutes * 60_000);
}

/** Moving the setting only moves reminders that were still scheduled for this device. */
export function updateMeetupDeviceEvents(tx: Tx, device: MeetupPushDevice, previous: MeetupPushDevice, now: Date) {
  const disabled = meetupPushEvent.kind.enumValues
    .filter((kind) => previous[meetupCategoryFor[kind]] && !device[meetupCategoryFor[kind]]);
  const own = eq(meetupPushEvent.deviceId, device.id);
  if (disabled.length) retireMeetupEvents(tx, and(own, inArray(meetupPushEvent.kind, disabled)), now);
  if (!device.meetupReminders || device.meetupReminderMinutes === previous.meetupReminderMinutes) return;
  const reminders = tx.select({ event: meetupPushEvent, start: meetup.startAt, pending: pushJob.id })
    .from(meetupPushEvent).innerJoin(meetup, and(eq(meetup.communityId, meetupPushEvent.communityId), eq(meetup.id, meetupPushEvent.meetupId)))
    .leftJoin(pushJob, and(eq(pushJob.category, "meetup"), eq(pushJob.messageId, meetupPushEvent.id), eq(pushJob.attempts, 0)))
    .where(and(own, eq(meetupPushEvent.kind, "reminder"), eq(meetupPushEvent.revoked, false))).all();
  for (const { event, start, pending } of reminders) {
    const dueAt = reminderDue(start, device.meetupReminderMinutes);
    if (!pending || event.dueAt <= now || dueAt <= now || !eligibleMeetup(tx, device, { ...event, dueAt }, now)) {
      retireMeetupEvents(tx, eq(meetupPushEvent.id, event.id), now);
      continue;
    }
    tx.update(meetupPushEvent).set({ dueAt }).where(eq(meetupPushEvent.id, event.id)).run();
    tx.update(pushJob).set({ availableAt: dueAt }).where(eq(pushJob.id, pending)).run();
  }
}

export function queueMeetupPush(focus: PushFocus): MeetupAlerts {
  return (tx, { communityId, id, actorId, now, ...alert }) => {
    function candidates(kind: MeetupPushEvent["kind"], audience: Audience, revision: number, onlyMember?: string) {
      const replied = audience === "members" ? undefined : exists(tx.select({ memberId: meetupRsvp.memberId }).from(meetupRsvp).where(and(
        eq(meetupRsvp.communityId, communityId), eq(meetupRsvp.meetupId, id), eq(meetupRsvp.proposalRevision, revision),
        eq(meetupRsvp.memberId, membership.id), audience === "attending" ? eq(meetupRsvp.answer, "yes") : isNotNull(meetupRsvp.answer),
      )));
      return tx.select({ device: pushDevice, recipientId: membership.id }).from(pushDevice)
        .innerJoin(membership, eq(membership.accountId, pushDevice.accountId)).innerJoin(user, eq(user.id, membership.accountId))
        .where(and(eq(membership.communityId, communityId), activeCommunityMember(), exists(activePushSession(tx, now)),
          eq(pushDevice[meetupCategoryFor[kind]], true), replied, onlyMember ? eq(membership.id, onlyMember) : ne(membership.id, actorId))).all();
    }

    function queue(source: Source, kind: MeetupPushEvent["kind"], audience: Audience, lastAt: Date, onlyMember?: string) {
      for (const { device, recipientId } of candidates(kind, audience, source.proposalRevision, onlyMember)) {
        const dueAt = kind === "reminder" ? reminderDue(lastAt, device.meetupReminderMinutes) : new Date(now.getTime() + (kind === "reply" ? groupWindowMs : 0));
        if (kind === "reminder" && dueAt <= now) continue;
        if (kind !== "reminder" && timingSuppresses(device, now)) continue;
        const expiresAt = new Date(Math.min(lastAt.getTime(), dueAt.getTime() + hourMs));
        if (dueAt >= expiresAt) continue;
        const event = { ...source, id: randomUUID(), deviceId: device.id, recipientId, kind, dueAt, expiresAt, revoked: false,
          replyActors: kind === "reply" ? [actorId] : null };
        const target = eligibleMeetup(tx, device, event, now);
        if (!target || (kind !== "reminder" && focus.focused(device.id, target.path, now))) continue;
        if (kind === "reply") {
          const grouped = tx.select({ id: meetupPushEvent.id, actors: meetupPushEvent.replyActors }).from(meetupPushEvent)
            .innerJoin(pushJob, and(eq(pushJob.category, "meetup"), eq(pushJob.messageId, meetupPushEvent.id)))
            .where(and(eq(meetupPushEvent.communityId, communityId), eq(meetupPushEvent.meetupId, id), eq(meetupPushEvent.kind, "reply"),
              eq(meetupPushEvent.proposalRevision, source.proposalRevision), eq(meetupPushEvent.deviceId, device.id),
              eq(pushJob.attempts, 0), gt(meetupPushEvent.dueAt, now))).get();
          if (grouped) {
            const replyActors = [...new Set([...(grouped.actors ?? []), actorId])];
            tx.update(meetupPushEvent).set({ replyActors }).where(eq(meetupPushEvent.id, grouped.id)).run();
            continue;
          }
        }
        if (!tx.insert(meetupPushEvent).values(event).onConflictDoNothing().returning({ id: meetupPushEvent.id }).get()) continue;
        tx.insert(pushJob).values({ id: event.id, messageId: event.id, category: "meetup", communityId, actorId: event.actorId,
          recipientId, deviceId: device.id, expiresAt, availableAt: dueAt }).run();
      }
    }

    if (alert.kind === "ballot") {
      const last = tx.select({ at: meetupBallotOption.startAt }).from(meetupBallotOption)
        .where(and(eq(meetupBallotOption.communityId, communityId), eq(meetupBallotOption.ballotId, id)))
        .orderBy(meetupBallotOption.startAt).all().at(-1);
      if (last) queue({ communityId, actorId, meetupId: null, ballotId: id, proposalRevision: 1, meetupVersion: 1 }, "ballot", "members", last.at);
      return;
    }
    const row = tx.select().from(meetup).where(and(eq(meetup.communityId, communityId), eq(meetup.id, id))).get();
    if (!row) return;
    const source = { communityId, actorId, meetupId: id, ballotId: null, proposalRevision: row.proposalRevision, meetupVersion: row.version };
    const reminders = and(eq(meetupPushEvent.communityId, communityId), eq(meetupPushEvent.meetupId, id), eq(meetupPushEvent.kind, "reminder"));
    if (alert.kind === "reply") {
      if (!alert.answerChanged) return;
      const reply = tx.select({ answer: meetupRsvp.answer }).from(meetupRsvp).where(and(eq(meetupRsvp.communityId, communityId),
        eq(meetupRsvp.meetupId, id), eq(meetupRsvp.proposalRevision, row.proposalRevision), eq(meetupRsvp.memberId, actorId))).get();
      if (reply?.answer === "yes" && row.status === "confirmed") {
        queue({ ...source, actorId: row.organizerId }, "reminder", "attending", row.startAt, actorId);
      } else {
        retireMeetupEvents(tx, and(reminders, eq(meetupPushEvent.recipientId, actorId)), now);
      }
      if (reply?.answer) queue({ ...source, actorId: row.organizerId }, "reply", "members", row.startAt, row.organizerId);
      return;
    }
    if (alert.kind === "proposed") {
      queue(source, "proposed", "members", row.startAt);
      return;
    }
    if (alert.kind === "confirmed") {
      queue(source, "confirmed", "responded", row.startAt);
      queue(source, "reminder", "attending", row.startAt);
      return;
    }
    if (alert.kind === "cancelled" || alert.previousProposalRevision !== row.proposalRevision) retireMeetupEvents(tx, reminders, now);
    queue({ ...source, proposalRevision: alert.previousProposalRevision }, alert.kind, "responded",
      alert.kind === "cancelled" ? new Date(now.getTime() + hourMs) : row.startAt);
  };
}
