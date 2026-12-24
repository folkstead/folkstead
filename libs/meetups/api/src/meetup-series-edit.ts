import { BadRequestException, ConflictException } from "@nestjs/common";
import { and, eq, gt, inArray, ne } from "drizzle-orm";
import { meetupMonthlyPositions, meetupMonthlyPositionSchema, meetupSeriesStart, meetupWallTime } from "#contracts/meetup";
import type { MeetupSeriesEdit, MeetupSeriesEditPreview } from "#contracts/meetup";
import { yesMayCarry } from "./carried-replies.js";
import { projectedMeetupSeriesDates } from "./meetup-series-dates.js";
import {
  firstFutureSeriesOrdinal, formatSeriesLocalStart, loadMeetupSeriesSchedule, projectedSeriesOrdinalAt,
  seriesLocalEpoch, seriesStartAt, seriesWallStart,
} from "./meetup-series.js";
import type { ProposalDetails, Transaction } from "./meetups.service.js";
import { meetup, meetupRsvp, meetupSeries } from "./schema.js";
import type { MeetupSeriesTemplate } from "./schema.js";

type Schedule = NonNullable<ReturnType<typeof loadMeetupSeriesSchedule>>;
type Rule = Schedule["rules"][number];
type SavedDate = typeof meetup.$inferSelect;
type ProjectedDate = ReturnType<typeof projectedMeetupSeriesDates>[number];
type SeriesDate = SavedDate | ProjectedDate;
type DateImpact = MeetupSeriesEditPreview["dates"][number];

function invalid(field: string, message: string): never {
  throw new BadRequestException({ code: "INVALID_INPUT", fieldErrors: { [field]: [message] } });
}

function collision() {
  throw new ConflictException({ code: "MEETUP_SERIES_COLLISION", message: "One of these start times already has a meetup. Choose another time." });
}

const epoch = ({ startAt }: { startAt: Date }) => startAt.getTime();
const at = (schedule: Schedule, ordinal: number) => schedule.rules.findLast((rule) => rule.fromOrdinal <= ordinal);
const numbers = (a: number, b: number) => a - b;

function slotTime(rule: Rule | undefined, ordinal: number, zone: string) {
  const local = rule && seriesWallStart(rule, ordinal);
  return local ? seriesStartAt(local, zone) : undefined;
}

function listedTime(details: Pick<ProposalDetails, "startAt" | "durationMinutes">) {
  return { startAt: details.startAt.toISOString(), durationMinutes: details.durationMinutes };
}

function dateDetails(date: ProposalDetails): ProposalDetails {
  const { title, description, startAt, planningZone, durationMinutes, mode, location, meetingUrl, arrivalNote } = date;
  return { title, description, startAt, planningZone, durationMinutes, mode, location, meetingUrl, arrivalNote };
}

function templateChanges(before: SeriesDate, after: ProposalDetails): Partial<MeetupSeriesTemplate> {
  return {
    ...(before.title !== after.title ? { title: after.title } : {}),
    ...(before.description !== after.description ? { description: after.description } : {}),
    ...(before.location !== after.location ? { location: after.location } : {}),
    ...(before.arrivalNote !== after.arrivalNote ? { arrivalNote: after.arrivalNote } : {}),
  };
}

function applyTemplate<T extends MeetupSeriesTemplate>(template: T, patch: Partial<MeetupSeriesTemplate>): T {
  if (template.mode === "online") {
    const { title = template.title, description = template.description } = patch;
    return { ...template, title, description };
  }
  return { ...template, ...patch };
}

function describeOverrides(row: SeriesDate, before: Rule | undefined, after: ProposalDetails, timeChanged: boolean, ordinal: number, zone: string) {
  const fields: DateImpact["overridden"] = [];
  const template = before?.template;
  if (template) {
    if (row.title !== after.title && row.title !== template.title) fields.push("title");
    if (row.description !== after.description && row.description !== template.description) fields.push("description");
    if (row.location !== after.location && row.location !== template.location) fields.push("location");
    if (row.arrivalNote !== after.arrivalNote && row.arrivalNote !== template.arrivalNote) fields.push("arrival note");
  }
  const original = slotTime(before, ordinal, zone);
  if (timeChanged && original && epoch(original) !== epoch(row) && epoch(after) !== epoch(row)) fields.push("time");
  if (before && row.durationMinutes !== after.durationMinutes && row.durationMinutes !== before.durationMinutes) fields.push("duration");
  return fields;
}

function dateScope(schedule: Schedule, ordinal: number) {
  return ordinal < (schedule.stopBeforeOrdinal ?? Infinity);
}

function monthlyAnchor(rule: Rule, fromOrdinal: number, localStart: string) {
  const monthlyWeekday = new Date(seriesLocalEpoch(localStart)).getUTCDay();
  // A fourth occurrence may also be last. Preserve an explicit last rule.
  const [first, ...others] = meetupMonthlyPositions(localStart);
  const monthlyPosition = rule.monthlyPosition === -1 && others.includes(-1) ? -1 : first;
  return { ...rule, fromOrdinal, localStart, monthlyWeekday, monthlyPosition };
}

function rulesWithEdit(schedule: Schedule, selectedOrdinal: number, selectedRule: Rule, details: ProposalDetails, patch: Partial<MeetupSeriesTemplate>,
  { startChanged, durationChanged, endDate, now }: { startChanged: boolean; durationChanged: boolean; endDate?: string | null | undefined; now: Date }) {
  const zone = schedule.planningZone;
  const newLocalStart = meetupWallTime(details.startAt, zone);
  const firstOldStart = seriesWallStart(selectedRule, selectedOrdinal);
  if (!firstOldStart) throw new RangeError("Invalid Meetup series edit anchor");
  const shift = seriesLocalEpoch(newLocalStart) - seriesLocalEpoch(firstOldStart);
  if (startChanged && meetupSeriesStart(newLocalStart, zone)?.startAt.getTime() !== epoch(details)) {
    invalid("localStart", "Choose the earlier occurrence of this repeated time for a series.");
  }

  // Recompute dates from the selected ordinal across subsequent template or
  // duration splits. A fixed day shift can skip February after a January edit.
  const monthly = startChanged && selectedRule.frequency === "monthly" && firstOldStart.slice(0, 10) !== newLocalStart.slice(0, 10)
    ? monthlyAnchor(selectedRule, selectedOrdinal, newLocalStart) : undefined;
  const clockChanged = firstOldStart.slice(10) !== newLocalStart.slice(10);

  function change(rule: Rule, ordinal: number): Rule {
    const pattern = rule.frequency === "monthly" ? monthly : undefined;
    const previous = seriesWallStart(pattern ?? rule, ordinal);
    if (!previous) invalid("localStart", "Choose a date supported by the series calendar.");
    let next = previous;
    if (startChanged) {
      next = rule.frequency === "monthly"
        ? previous.slice(0, 10) + (clockChanged ? newLocalStart : rule.localStart).slice(10)
        : formatSeriesLocalStart(seriesLocalEpoch(previous) + shift);
    }
    if (!/^\d{4}-/.test(next)) invalid("localStart", "Choose a date supported by the series calendar.");
    return {
      ...rule, fromOrdinal: ordinal, localStart: next,
      monthlyWeekday: pattern?.monthlyWeekday ?? rule.monthlyWeekday,
      monthlyPosition: pattern?.monthlyPosition ?? rule.monthlyPosition,
      durationMinutes: durationChanged ? details.durationMinutes : rule.durationMinutes,
      endDate: endDate === undefined ? rule.endDate : endDate,
      template: rule.template && applyTemplate(rule.template, patch),
    };
  }

  const changedRanges = new Set<number>();
  // Whether any replaced monthly rule, including a later split, took another weekday or position.
  let patternReplaced = false;
  const rules = schedule.rules.flatMap((rule, index) => {
    const before = Math.min(schedule.rules[index + 1]?.fromOrdinal ?? Infinity, schedule.stopBeforeOrdinal ?? Infinity);
    // Keep nominally elapsed dates in their original rule even when a later ordinal was moved across them.
    const boundary = Math.max(selectedOrdinal, firstFutureSeriesOrdinal(rule, zone, now));
    if (boundary >= before) return [rule];
    const next = change(rule, boundary);
    const originalAtBoundary = seriesWallStart(rule, boundary);
    if (next.localStart === originalAtBoundary && next.monthlyPosition === rule.monthlyPosition && next.monthlyWeekday === rule.monthlyWeekday
      && next.durationMinutes === rule.durationMinutes && next.endDate === rule.endDate
      && JSON.stringify(next.template) === JSON.stringify(rule.template)) return [rule];
    const first = startChanged ? slotTime(next, boundary, zone) : undefined;
    if (first && first.startAt <= now) {
      invalid("localStart", "Choose future times for all affected meetups.");
    }
    changedRanges.add(boundary);
    if (rule.frequency === "monthly") {
      patternReplaced ||= next.monthlyWeekday !== rule.monthlyWeekday || next.monthlyPosition !== rule.monthlyPosition;
    }
    return boundary === rule.fromOrdinal ? [next] : [rule, next];
  });
  // Only a new weekday or position is worth naming in the review.
  const monthlyRule = patternReplaced && monthly?.monthlyWeekday != null && monthly.monthlyPosition !== undefined
    ? { weekday: monthly.monthlyWeekday, position: meetupMonthlyPositionSchema.parse(monthly.monthlyPosition) } : undefined;
  return { rules, change, changedRanges, monthlyRule };
}

function checkCollisions(tx: Transaction, schedule: Schedule, next: Schedule, changes: readonly {
  row: SavedDate; details: ProposalDetails | null;
}[], projected: readonly { seriesOrdinal: number; startAt: Date }[], now: Date, changedRanges: ReadonlySet<number>, selected: SeriesDate,
  selectedAfter: ProposalDetails | null) {
  const { communityId, organizerId } = schedule;
  const saved = tx.select().from(meetup).where(and(eq(meetup.communityId, communityId), eq(meetup.organizerId, organizerId),
    gt(meetup.startAt, now), ne(meetup.status, "cancelled"))).all();
  const otherSeries = tx.select({ id: meetupSeries.id }).from(meetupSeries)
    .where(and(eq(meetupSeries.communityId, communityId), eq(meetupSeries.organizerId, organizerId), ne(meetupSeries.id, schedule.id))).all()
    .flatMap(({ id }) => loadMeetupSeriesSchedule(tx, communityId, id) ?? []);
  const byId = new Map(changes.map((date) => [date.row.id, date.details]));
  const savedByStart = new Map<number, string[]>();
  for (const row of saved) {
    const time = byId.get(row.id);
    if (time === null) continue;
    const start = epoch(time ?? row);
    savedByStart.set(start, [...savedByStart.get(start) ?? [], row.id]);
  }
  if (selectedAfter && !("createdAt" in selected)) {
    const start = epoch(selectedAfter);
    savedByStart.set(start, [...savedByStart.get(start) ?? [], selected.id]);
  }

  const moved = changes.flatMap(({ row, details }) =>
    details && epoch(row) !== epoch(details) ? [{ id: row.id, startAt: details.startAt }] : []);
  if (selectedAfter && !("createdAt" in selected) && epoch(selectedAfter) !== epoch(selected)) {
    moved.push({ id: selected.id, startAt: selectedAfter.startAt });
  }
  const changedRulesContain = (ordinal: number) => {
    const rule = at(next, ordinal);
    return rule !== undefined && changedRanges.has(rule.fromOrdinal);
  };
  const projectedChanged = (ordinal: number, start: Date) =>
    changedRulesContain(ordinal) && projectedSeriesOrdinalAt(schedule, start, (original) => original === ordinal) === undefined;
  const otherProjection = (start: Date) => otherSeries.some((series) => projectedSeriesOrdinalAt(series, start) !== undefined);
  for (const { id, startAt } of moved) {
    if (savedByStart.get(startAt.getTime())?.some((other) => other !== id)
      || projectedSeriesOrdinalAt(next, startAt) !== undefined || otherProjection(startAt)) collision();
  }
  if (!changedRanges.size) return;
  // Check every saved start, including exceptions beyond the projected dates shown in the review.
  for (const start of savedByStart.keys()) {
    const date = new Date(start);
    const ordinal = projectedSeriesOrdinalAt(next, date, (candidate) => projectedChanged(candidate, date));
    if (ordinal !== undefined) collision();
  }
  for (const date of projected) {
    if (!projectedChanged(date.seriesOrdinal, date.startAt)) continue;
    if (projectedSeriesOrdinalAt(next, date.startAt, (ordinal) => ordinal !== date.seriesOrdinal) !== undefined || otherProjection(date.startAt)) collision();
  }
}

export function planSeriesEdit(tx: Transaction, schedule: Schedule, selected: SeriesDate, input: MeetupSeriesEdit,
  details: ProposalDetails, now: Date) {
  const ordinal = selected.seriesOrdinal;
  const selectedRule = ordinal === null ? undefined : at(schedule, ordinal);
  if (ordinal === null || !selectedRule) throw new ConflictException({ code: "MEETUP_ACTION_UNAVAILABLE" });
  const future = input.scope === "future";
  const startChanged = epoch(selected) !== epoch(details);
  const durationChanged = selected.durationMinutes !== details.durationMinutes;
  if (future && (selected.mode !== details.mode || selected.meetingUrl !== details.meetingUrl || selected.planningZone !== details.planningZone)) {
    invalid("mode", "Change the participation mode, planning zone, or meeting link for one meetup at a time.");
  }
  const patch = templateChanges(selected, details);
  const { endDate } = input;
  const scope = and(eq(meetup.communityId, schedule.communityId), eq(meetup.seriesId, schedule.id));
  const eligible = (date: SeriesDate, dateOrdinal: number) => date.status !== "cancelled" && date.startAt > now
    && (future ? dateOrdinal >= ordinal && dateScope(schedule, dateOrdinal) : dateOrdinal === ordinal);
  const saved = tx.select().from(meetup).where(scope).all().filter((date) =>
    date.seriesOrdinal !== null && eligible(date, date.seriesOrdinal));
  const ruleEdit = future
    ? rulesWithEdit(schedule, ordinal, selectedRule, details, patch, { startChanged, durationChanged, endDate, now })
    : undefined;
  const next = { ...schedule, rules: ruleEdit?.rules ?? schedule.rules,
    savedOrdinals: new Set([...schedule.savedOrdinals, ordinal]) };

  function revised(row: SeriesDate, rowOrdinal: number): {
    details: ProposalDetails | null; adjusted: boolean; overridden: DateImpact["overridden"];
  } {
    const previous = at(schedule, rowOrdinal);
    if (!ruleEdit || !previous) return { details, adjusted: false, overridden: [] };
    const rule = ruleEdit.change(previous, rowOrdinal);
    const localDate = rule.localStart.slice(0, 10);
    const time = startChanged ? slotTime(rule, rowOrdinal, schedule.planningZone) : undefined;
    const outsideEnd = rule.endDate !== null && localDate > rule.endDate;
    const shortened = endDate !== undefined && endDate !== null && (previous.endDate === null || endDate < previous.endDate);
    if (outsideEnd && (shortened || startChanged && previous.endDate !== null
      && (seriesWallStart(previous, rowOrdinal)?.slice(0, 10) ?? "") <= previous.endDate)) {
      return { details: null, adjusted: false, overridden: [] };
    }
    if (time && time.startAt <= now) invalid("localStart", "Choose future times for all affected meetups.");
    const changed = {
      ...applyTemplate(dateDetails(row), patch),
      startAt: time?.startAt ?? row.startAt,
      durationMinutes: durationChanged ? details.durationMinutes : row.durationMinutes,
    };
    return { details: changed, adjusted: time?.adjusted ?? false,
      overridden: describeOverrides(row, previous, changed, startChanged, rowOrdinal, schedule.planningZone) };
  }

  const savedPlans = saved.flatMap((row) => row.seriesOrdinal === null ? [] : [{ row, ...revised(row, row.seriesOrdinal) }]);
  const replyRows = saved.length ? tx.select({
    meetupId: meetupRsvp.meetupId, memberId: meetupRsvp.memberId, version: meetupRsvp.version,
    answer: meetupRsvp.answer, mode: meetupRsvp.participationMode, reason: meetupRsvp.declineReason,
  }).from(meetupRsvp).innerJoin(meetup, and(eq(meetup.communityId, meetupRsvp.communityId), eq(meetup.id, meetupRsvp.meetupId),
    eq(meetup.proposalRevision, meetupRsvp.proposalRevision)))
    .where(and(eq(meetupRsvp.communityId, schedule.communityId), inArray(meetupRsvp.meetupId, saved.map(({ id }) => id))))
    .orderBy(meetupRsvp.memberId).all() : [];
  const oldProjection = future ? projectedMeetupSeriesDates(schedule, now).filter((date) => eligible(date, date.seriesOrdinal)) : [];
  const newProjection = future ? projectedMeetupSeriesDates(next, now).filter((date) => eligible(date, date.seriesOrdinal)) : [];
  if (startChanged || endDate !== undefined) {
    // A reviewed date may move beyond the browse window. Its new time still must be collision-free.
    const projectedByOrdinal = new Map(newProjection.map((date) => [date.seriesOrdinal, date]));
    const movedBeyondWindow = oldProjection.flatMap((date) => {
      if (date.seriesOrdinal === ordinal || projectedByOrdinal.has(date.seriesOrdinal)) return [];
      const { details: changed } = revised(date, date.seriesOrdinal);
      return changed ? [{ seriesOrdinal: date.seriesOrdinal, startAt: changed.startAt }] : [];
    });
    checkCollisions(tx, schedule, next, savedPlans, [...newProjection, ...movedBeyondWindow], now,
      ruleEdit?.changedRanges ?? new Set(), selected, revised(selected, ordinal).details);
  }
  const before = new Map<number, SeriesDate>(oldProjection.map((date) => [date.seriesOrdinal, date]));
  const after = new Map(newProjection.map((date) => [date.seriesOrdinal, date]));
  for (const row of saved) if (row.seriesOrdinal !== null) before.set(row.seriesOrdinal, row);
  before.set(ordinal, selected);
  const impacted = [...new Set([...before.keys(), ...after.keys()])].sort(numbers).flatMap((dateOrdinal) => {
    const old = before.get(dateOrdinal);
    const persisted = old && "createdAt" in old;
    const projected = after.get(dateOrdinal);
    const result = old && (persisted || dateOrdinal === ordinal) ? revised(old, dateOrdinal) : undefined;
    // A date moved outside the preview window still exists at its revised time.
    const related = old && !result && !projected ? revised(old, dateOrdinal) : undefined;
    const changed = result ? result.details : projected ?? related?.details;
    const adjusted = result?.adjusted ?? related?.adjusted
      ?? (projected && slotTime(at(next, dateOrdinal), dateOrdinal, schedule.planningZone)?.adjusted) ?? false;
    const nextDetails = changed ? dateDetails(changed) : undefined;
    const oldDetails = old && dateDetails(old);
    const freshReplies = !!oldDetails && !!nextDetails && (
      epoch(oldDetails) !== epoch(nextDetails) || oldDetails.planningZone !== nextDetails.planningZone
      || oldDetails.durationMinutes !== nextDetails.durationMinutes || oldDetails.mode !== nextDetails.mode
      || oldDetails.location !== nextDetails.location || oldDetails.meetingUrl !== nextDetails.meetingUrl
    );
    const replies = old ? replyRows.filter(({ meetupId }) => meetupId === old.id)
      .map(({ memberId, version, answer, mode, reason }) => ({ memberId, version, answer, mode, reason })) : [];
    if (JSON.stringify(oldDetails) === JSON.stringify(nextDetails)) return [];
    const impact: DateImpact = {
      ordinal: dateOrdinal, title: changed?.title ?? old?.title ?? details.title,
      before: old ? listedTime(old) : null, after: changed ? listedTime(changed) : null,
      saved: persisted === true, adjusted, overridden: result?.overridden ?? [],
      freshReplies, replyCount: replies.filter(({ answer }) => answer !== null).length,
      yesMayCarry: !!oldDetails && !!nextDetails && yesMayCarry(oldDetails, nextDetails) && replies.some(({ answer }) => answer === "yes"),
    };
    return [{ impact, snapshot: [dateOrdinal, old?.version, old?.proposalRevision, old?.status, oldDetails, nextDetails, replies] }];
  });
  return {
    schedule, monthlyRule: ruleEdit?.monthlyRule, rules: ruleEdit?.rules, changedRules: ruleEdit ? ruleEdit.rules.filter(({ fromOrdinal }) => ruleEdit.changedRanges.has(fromOrdinal)) : [],
    writes: savedPlans.filter(({ row, details: nextDetails }) => JSON.stringify(dateDetails(row)) !== JSON.stringify(nextDetails)),
    dates: impacted.map(({ impact }) => impact).sort((a, b) =>
      (a.before?.startAt ?? a.after?.startAt ?? "").localeCompare(b.before?.startAt ?? b.after?.startAt ?? "") || a.ordinal - b.ordinal),
    snapshot: impacted.map(({ snapshot }) => snapshot),
  };
}
