import { Link, useRouter } from "@tanstack/react-router";
import { useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { z } from "zod";
import type { Community } from "@folkstead/contracts/community";
import type { ActivityIdea } from "@folkstead/contracts/activity-idea";
import {
  arrivalNoteMaxLength, createMeetupSchema, durationSchema, meetupDetailSchema, meetupModeSchema, meetupSeriesEditPreviewSchema, meetupSeriesEditSchema,
  meetupSeriesProposalPreviewSchema, meetupSeriesProposalSchema,
  meetupMonthlyPositions, meetupTimeOptions, meetupWallTime, updateMeetupSchema,
} from "@folkstead/contracts/meetup";
import type {
  CreateMeetup, MeetupDetail, MeetupSeriesEdit, MeetupSeriesEditPreview, MeetupSeriesProposal, MeetupSeriesProposalPreview,
} from "@folkstead/contracts/meetup";
import { Button, Field, InlineError, Notice, PageHeader, SectionHeading, Segmented } from "@folkstead/ui/controls";
import { Sheet } from "@folkstead/ui/sheet";
import { Tray } from "@folkstead/ui/tray";
import { meetupAncestors } from "./meetup-ancestors";
import {
  accessDenied, api, ApiError, jsonPost, knowsTimeZone, NoticeContext, PageUnavailable, sameTimeZone, timeZoneCity, timeZoneNote, TimeZoneSheet, UnsavedContext,
  UpdateNotice, useAction, useLivePage, useNow, useUnsaved,
} from "#platform/web";
import { SuggestedTimeCards, type loadSuggestedTimes, useWindowFit, WholeMeetup, windowSummary } from "#usual-times/web";
import { DurationField, joinStart, SheetRow, splitStart } from "./form-parts";
import { monthlyRuleLabel } from "./meetup-labels";
import { MeetupStatus, MeetupTime, modeLabels, nextMeetupTime, plannedTime } from "./meetup-time";
import { meetupPath, useMeetupResource, useMeetupWrite } from "./resource";
import { chosenOffset, resolvedOffset, spelledZone, timeProblem, validZone, WhichTimeField } from "./time-choice";
import { ideaAncestors, ideasPath } from "./activity-ideas-links";
import { MeetupScope } from "./meetup-scope";
import { MeetupSeriesEditReview } from "./meetup-series-edit-review";
import { MeetupSeriesProposalReview } from "./meetup-series-proposal-review";

type Draft = Omit<CreateMeetup, "localStart" | "durationMinutes" | "utcOffsetMinutes"> & {
  /** The two halves of `localStart`, each empty until it is filled. */
  date: string;
  time: string;
  durationMinutes: string;
  utcOffsetMinutes: number | null;
};

type Repeat = "none" | MeetupSeriesProposal["frequency"];
const repeatLabels: Record<Repeat, string> = { none: "Does not repeat", daily: "Daily", weekly: "Weekly", monthly: "Monthly" };
const repeats = ["none", "daily", "weekly"] as const;
// Only the choice itself says Both. The stored value and its name everywhere else stay Hybrid.
const modeChoices = meetupModeSchema.options.map((value) => ({ value, label: value === "hybrid" ? "Both" : modeLabels[value] }));

/** Use the community zone for a new draft without a suggested time. */
function makeDraft(communityZone: string, meetup?: MeetupDetail, source?: MeetupDetail, idea?: ActivityIdea): Draft {
  if (!meetup) {
    const suggested = source && nextMeetupTime(source);
    return {
      title: idea?.title ?? source?.title ?? "", description: idea?.description ?? source?.description ?? "",
      ...splitStart(suggested?.localStart ?? ""), planningZone: suggested?.planningZone ?? spelledZone(communityZone), utcOffsetMinutes: null,
      durationMinutes: String(source?.durationMinutes ?? 60), mode: source?.mode ?? "in-person", location: "", meetingUrl: "",
      arrivalNote: source?.arrivalNote ?? "",
    };
  }
  const { title, description, planningZone, planningStart, startAt, durationMinutes, mode, location, meetingUrl, arrivalNote } = meetup;
  // A browser that does not know the zone takes the server's reading of the saved start. An older server sends none.
  const known = validZone(planningZone);
  const localStart = known ? meetupWallTime(startAt, planningZone) : planningStart?.localStart ?? "";
  const utcOffsetMinutes = (known
    ? meetupTimeOptions(localStart, planningZone).find((option) => Date.parse(option.startAt) === Date.parse(startAt))
    : planningStart)?.utcOffsetMinutes ?? null;
  return { title, description, planningZone, ...splitStart(localStart), utcOffsetMinutes, durationMinutes: String(durationMinutes), mode, location, meetingUrl, arrivalNote };
}

/** The draft an organizer starts from when they take up a suggested start. The saved Meetup stays the base. */
function startingAt(draft: Draft, startAt: string): Draft {
  // Without the zone the start has no wall time here. The form asks for a zone, then fills it in.
  if (!validZone(draft.planningZone)) return { ...draft, date: "", time: "", utcOffsetMinutes: null };
  const localStart = meetupWallTime(startAt, draft.planningZone);
  return { ...draft, ...splitStart(localStart), utcOffsetMinutes: chosenOffset(meetupTimeOptions(localStart, draft.planningZone), startAt) };
}

function startChanged(draft: Draft, base: Draft) {
  return draft.date !== base.date || draft.time !== base.time || draft.planningZone !== base.planningZone;
}

function scheduleChanged(draft: Draft, base: Draft) {
  return startChanged(draft, base)
    || (draft.utcOffsetMinutes !== null && draft.utcOffsetMinutes !== base.utcOffsetMinutes)
    || Number(draft.durationMinutes) !== Number(base.durationMinutes)
    || draft.mode !== base.mode || (draft.mode !== "online" && draft.location.trim() !== base.location)
    || (draft.mode !== "in-person" && draft.meetingUrl.trim() !== base.meetingUrl);
}

/** A new time or length on the same day can keep some Yes replies. The server decides which, and never says why. */
function yesMayCarry(draft: Draft, base: Draft) {
  return draft.date === base.date && draft.planningZone === base.planningZone
    && draft.mode === base.mode && (draft.mode === "online" || draft.location.trim() === base.location)
    && (draft.mode === "in-person" || draft.meetingUrl.trim() === base.meetingUrl);
}

/** The arrival note alone tells members who replied without asking them to reply again. */
function arrivalNoteChanged(draft: Draft, base: Draft) {
  return (draft.mode === "online" ? "" : draft.arrivalNote.trim()) !== base.arrivalNote;
}

/** A disabled control cannot take focus, so the first one that can does. */
function focusFirstProblem(form: HTMLFormElement | null) {
  Array.from(form?.querySelectorAll<HTMLElement>('[aria-invalid="true"], [data-invalid]') ?? [])
    .find((control) => !control.matches(":disabled"))?.focus();
}

export function EditMeetup({ community, initial, suggestedStart }: { community: Community; initial: MeetupDetail; suggestedStart?: string }) {
  const resource = useMeetupResource(initial, meetupPath(community.id, initial.id), meetupDetailSchema);
  // Replies do not change what the form edits, so only a new version of the Meetup is announced.
  const { report } = useLivePage("meetups", resource, (fresh, shown) => fresh.version !== shown.version);
  if (resource.unavailable) return <PageUnavailable />;
  return <UnsavedContext.Provider value={report}>
    <MeetupForm community={community} latest={resource.data} {...(suggestedStart ? { suggestedStart } : {})} refresh={resource.refresh}
      refreshing={resource.refreshing} refreshError={resource.refreshError} denyAccess={resource.denyAccess} />
    <UpdateNotice message="This meetup was updated." resource={resource} />
  </UnsavedContext.Provider>;
}

export function MeetupForm({ community, latest, source, idea, suggestedTimes, suggestedStart, refresh, refreshing = false, refreshError = "", denyAccess }: {
  community: Community;
  latest?: MeetupDetail;
  /** A completed Meetup that seeds a new proposal. */
  source?: MeetupDetail;
  idea?: ActivityIdea;
  /** Read with the route, so the cards do not push the fields down when they arrive. */
  suggestedTimes?: Awaited<ReturnType<typeof loadSuggestedTimes>>;
  /** Fills the start of an edit with a member's suggestion. */
  suggestedStart?: string;
  refresh?: () => Promise<void>;
  refreshing?: boolean;
  refreshError?: string;
  denyAccess?: () => Promise<void>;
}) {
  const [base, setBase] = useState(() => ({ draft: makeDraft(community.timeZone, latest, source, idea), version: latest?.version }));
  const [draft, setDraft] = useState(() => suggestedStart && latest?.canReschedule ? startingAt(base.draft, suggestedStart) : base.draft);
  const [saved, setSaved] = useState<string>();
  const [following, setFollowing] = useState(false);
  const [endDraft, setEndDraft] = useState<string | null>();
  const [repeat, setRepeat] = useState<Repeat>("none");
  /** Which monthly choice was made where a date is both the fourth and the last weekday. */
  const [monthlyLast, setMonthlyLast] = useState(false);
  const [reviewed, setReviewed] = useState<{ input: MeetupSeriesEdit; impact: MeetupSeriesEditPreview }>();
  const [proposalReview, setProposalReview] = useState<{ input: MeetupSeriesProposal; schedule: MeetupSeriesProposalPreview }>();
  const [sheet, setSheet] = useState<"repeat" | "zone">();
  const form = useRef<HTMLFormElement>(null);
  const repeatRow = useRef<HTMLButtonElement>(null);
  const zoneRow = useRef<HTMLButtonElement>(null);
  const startErrorId = useId();
  const repeatSheetId = useId();
  const zoneSheetId = useId();
  const summaryId = useId();
  const now = useNow();
  const preview = useAction();
  const router = useRouter();
  const offerRepeat = !latest && !idea;
  const standing = offerRepeat && repeat !== "none";
  const action = useMeetupWrite(denyAccess, latest?.seriesEdit ? async () => {
    setReviewed(undefined);
    await refresh?.();
  } : offerRepeat ? () => {
    setProposalReview(undefined);
  } : undefined);
  const notice = useContext(NoticeContext);
  const params = { slug: community.slug };
  const editing = !!latest;
  useUnsaved(editing, action.pending);
  const stale = latest?.version !== base.version;
  const canEdit = latest?.canEdit ?? true;
  const canReschedule = latest?.canReschedule ?? true;
  const series = latest?.seriesEdit;
  const editFollowing = !!series?.canEditFollowing && following;
  const showEndDate = editFollowing && canReschedule && !series?.stopped;
  const endDate = endDraft === undefined ? series?.endDate ?? null : endDraft;
  const endChanged = showEndDate && endDraft !== undefined && endDraft !== series?.endDate;
  const scheduleEdit = canReschedule && scheduleChanged(draft, base.draft);
  const noteEdit = canReschedule && arrivalNoteChanged(draft, base.draft);
  const pending = preview.pending || action.pending;
  // Without the zone here and the server's reading of the start, an edit that cannot move the Meetup has nothing to send.
  const unsavable = !canReschedule && !validZone(base.draft.planningZone) && !base.draft.date;
  const disabled = !canEdit || unsavable || !!saved || pending;
  const unsaved = !saved && (pending || endChanged || standing || scheduleChanged(draft, base.draft) || arrivalNoteChanged(draft, base.draft) || draft.title !== base.draft.title || draft.description !== base.draft.description);
  const localStart = joinStart(draft);
  const monthlyPositions = meetupMonthlyPositions(draft.date);
  const monthlyPosition = monthlyLast && monthlyPositions.includes(-1) ? -1 : monthlyPositions[0];
  const weekday = new Date(draft.date + "T00:00Z").getUTCDay();
  const monthlyLabel = monthlyPosition === undefined ? repeatLabels.monthly : monthlyRuleLabel(weekday, monthlyPosition);
  const repeatLabel = repeat === "monthly" ? monthlyLabel : repeatLabels[repeat];
  const repeatChoices = [
    ...repeats.map((frequency) => ({ frequency, position: undefined, label: repeatLabels[frequency] })),
    ...monthlyPositions.map((position) => ({ frequency: "monthly" as const, position, label: monthlyRuleLabel(weekday, position) })),
  ];
  const timeOptions = useMemo(() => meetupTimeOptions(localStart, draft.planningZone), [localStart, draft.planningZone]);
  // In a zone this browser does not know, only the saved start can be sent, with the offset it was saved with.
  const unknownZone = !validZone(draft.planningZone);
  const keptStart = editing && unknownZone && !startChanged(draft, base.draft);
  const selectedOffset = unknownZone
    ? (keptStart ? base.draft.utcOffsetMinutes ?? undefined : undefined)
    : resolvedOffset(timeOptions, draft.utcOffsetMinutes);
  const cannotWorkOut = `This browser can’t work out times in ${timeZoneCity(draft.planningZone)}`;
  const startAdvice = base.draft.date
    ? `To change when it starts, ${editFollowing ? "use Only this meetup and " : ""}choose another time zone.`
    : `To save, ${editFollowing ? "use Only this meetup, " : ""}choose another time zone, then enter the date and start time.`;
  const zoneProblem = !unknownZone || selectedOffset !== undefined ? undefined
    : editing ? `${cannotWorkOut}. ${startAdvice}` : `${cannotWorkOut}. Choose another time zone, then enter the date and start time.`;
  // This and following dates keep their zone row disabled, so the problem goes on the start, which can be changed.
  const startProblem = editFollowing ? zoneProblem : undefined;
  const fieldError = (name: string) => action.status.fields[name]?.[0] ?? preview.status.fields[name]?.[0];
  // Each submit that finds problems has a new status, also when they are the same ones, so each moves focus to the first.
  useEffect(() => {
    if (Object.keys(action.status.fields).length && !action.pending) focusFirstProblem(form.current);
  }, [action.status, action.pending]);
  useEffect(() => {
    if (Object.keys(preview.status.fields).length && !preview.pending) focusFirstProblem(form.current);
  }, [preview.status, preview.pending]);

  function clearImpact() {
    setReviewed(undefined);
    setProposalReview(undefined);
    preview.setStatus({ message: "", fields: {} });
    if (standing) action.acknowledge();
  }

  function keepEditing() {
    clearImpact();
    if (standing) repeatRow.current?.focus();
  }

  function change(values: Partial<Draft>) {
    clearImpact();
    setDraft((current) => ({ ...current, ...values }));
  }

  /** Another date, time or zone asks again which time is meant when it occurs twice. */
  function changeStart(values: Partial<Pick<Draft, "date" | "time" | "planningZone">>) {
    change({ ...values, utcOffsetMinutes: null });
  }

  function review(meetup: MeetupDetail) {
    clearImpact();
    const next = makeDraft(community.timeZone, meetup);
    const original = base.draft;
    const timeChanged = startChanged(draft, original)
      || (draft.utcOffsetMinutes !== null && draft.utcOffsetMinutes !== original.utcOffsetMinutes);
    const modeChanged = draft.mode !== original.mode;
    const keepTime = canReschedule && timeChanged;
    setDraft({
      date: keepTime ? draft.date : next.date,
      time: keepTime ? draft.time : next.time,
      planningZone: keepTime ? draft.planningZone : next.planningZone,
      utcOffsetMinutes: keepTime ? draft.utcOffsetMinutes : next.utcOffsetMinutes,
      mode: canReschedule && modeChanged ? draft.mode : next.mode,
      location: canReschedule && draft.location.trim() !== original.location ? draft.location : next.location,
      meetingUrl: canReschedule && draft.meetingUrl.trim() !== original.meetingUrl ? draft.meetingUrl : next.meetingUrl,
      arrivalNote: canReschedule && draft.arrivalNote.trim() !== original.arrivalNote ? draft.arrivalNote : next.arrivalNote,
      durationMinutes: canReschedule && draft.durationMinutes !== original.durationMinutes ? draft.durationMinutes : next.durationMinutes,
      title: draft.title !== original.title ? draft.title : next.title,
      description: draft.description !== original.description ? draft.description : next.description,
    });
    setBase({ draft: next, version: meetup.version });
    action.acknowledge();
  }

  async function onSaved(id: string) {
    setSaved(id);
    notice(editFollowing ? "Meetup series updated." : editing ? "Meetup updated." : standing ? "Meetup series proposed." : "Meetup proposed.");
    await router.navigate({ to: "/c/$slug/meetups/$meetupId", params: { ...params, meetupId: id }, replace: true });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || refreshing || refreshError) return;
    if (action.uncertain) {
      void action.retry();
      return;
    }
    if (disabled || stale || action.conflict) return;
    const path = idea ? ideasPath(community.id, idea.id) + "/proposal" : meetupPath(community.id, latest?.id);
    if (series && reviewed) {
      void action.write(path + "/series-edit", "PATCH", { ...reviewed.input, revision: reviewed.impact.revision }, onSaved, refresh);
      return;
    }
    if (standing && proposalReview) {
      void action.write(path + "/series", "POST", { ...proposalReview.input, revision: proposalReview.schedule.revision }, onSaved);
      return;
    }
    const { date, time, ...schedule } = canReschedule ? draft : base.draft;
    const offset = canReschedule ? selectedOffset : base.draft.utcOffsetMinutes;
    const incomplete = !date || !time;
    const problem = timeProblem({ localStart, planningZone: draft.planningZone, options: timeOptions, offset });
    const timeFields: Record<string, string[]> = {
      ...(!date && { date: ["Enter a date."] }), ...(!time && { time: ["Enter a start time."] }),
      // A live message already explains a saved zone this browser does not know, so that key is not shown and only blocks the save.
      ...(problem?.field === "planningZone" ? { [zoneProblem ? "unshownZone" : "planningZone"]: ["Choose another time zone."] }
        : problem && !incomplete && { [problem.field]: [problem.message] }),
    };
    // Check the time and every other field together, so one submit reports every problem.
    const input = {
      ...schedule, localStart: joinStart({ date, time }), title: draft.title, description: draft.description,
      durationMinutes: Number(schedule.durationMinutes), utcOffsetMinutes: offset ?? 0,
      location: schedule.mode === "online" ? "" : schedule.location,
      meetingUrl: schedule.mode === "in-person" ? "" : schedule.meetingUrl,
      arrivalNote: schedule.mode === "online" ? "" : schedule.arrivalNote,
    };
    const { proposing, result } = standing
      ? { proposing: true as const, result: meetupSeriesProposalSchema.safeParse({
        ...input, frequency: repeat, endDate, ...(repeat === "monthly" && monthlyPosition !== undefined ? { monthlyPosition } : {}),
      }) }
      : { proposing: false as const, result: editing
        ? updateMeetupSchema.safeParse({ ...input, expectedVersion: base.version }) : createMeetupSchema.safeParse(input) };
    if (!result.success || Object.keys(timeFields).length) {
      const schemaFields: Record<string, string[]> = result.success ? {} : { ...z.flattenError(result.error).fieldErrors };
      // The empty half already says what is missing.
      if (incomplete) {
        delete schemaFields.localStart;
        delete schemaFields.monthlyPosition;
      }
      action.setStatus({ message: "Check the highlighted fields.", fields: { ...schemaFields, ...timeFields } });
      return;
    }
    if (proposing) {
      const proposal = result.data;
      action.acknowledge();
      void preview.run(async (isCurrent) => {
        try {
          const schedule = await api(path + "/series/preview", meetupSeriesProposalPreviewSchema, jsonPost(proposal));
          if (isCurrent()) setProposalReview({ input: proposal, schedule });
        } catch (error) {
          if (!accessDenied(error)) throw error;
          if (denyAccess) await denyAccess();
          else await router.invalidate();
        }
      });
      return;
    }
    if (series) {
      const seriesInput = meetupSeriesEditSchema.safeParse({
        scope: editFollowing ? "future" : "one", edit: result.data, ...(endChanged ? { endDate } : {}),
      });
      if (!seriesInput.success) {
        action.setStatus({ message: "Check the highlighted fields.", fields: z.flattenError(seriesInput.error).fieldErrors });
        return;
      }
      action.acknowledge();
      void preview.run(async (isCurrent) => {
        try {
          const impact = await api(path + "/edit-preview", meetupSeriesEditPreviewSchema, jsonPost(seriesInput.data));
          if (isCurrent()) setReviewed({ input: seriesInput.data, impact });
        } catch (error) {
          if (accessDenied(error) && denyAccess) return denyAccess();
          if (error instanceof ApiError && error.code === "MEETUP_STALE") await refresh?.();
          throw error;
        }
      });
      return;
    }
    const payload = idea ? { ...result.data, expectedVersion: idea.version } : result.data;
    void action.write(path, editing ? "PATCH" : "POST", payload, onSaved, refresh);
  }

  const startError = fieldError("localStart") ? { "aria-invalid": true, "aria-describedby": startErrorId } : {};
  const plannedAt = timeOptions.find((option) => option.utcOffsetMinutes === selectedOffset)?.startAt;
  const duration = durationSchema.safeParse(Number(draft.durationMinutes));
  const fit = useWindowFit(community.id, canReschedule ? plannedAt : undefined, duration.data);
  const planned = plannedAt && plannedTime(plannedAt, duration.data, draft.planningZone, now);
  const summaryHint = !localStart ? "Add a date and time."
    : unknownZone ? (keptStart ? "The start time stays the same." : "Choose another time zone.")
    : timeOptions.length > 1 ? "Choose which time you mean." : "Choose another time.";

  const endDateField = endDate !== null && <Field label="End date" error={fieldError("endDate")} hint="The series can meet on this date."
    controlProps={{ name: "endDate", value: endDate, type: "date", disabled, required: true,
      ...(standing ? { min: draft.date } : {}),
      onChange: (event) => {
        clearImpact();
        setEndDraft(event.target.value);
      } }} />;

  return (
    <>
      <PageHeader plain eyebrow={community.name} title={editing ? "Edit Meetup" : "Propose a Meetup"}
        ancestors={idea ? ideaAncestors(community.slug, true) : meetupAncestors(community.slug, latest ?? source)}
        actions={refresh && [{ label: "Refresh", icon: "refresh", variant: "quiet", pending: refreshing, onSelect: () => void refresh() }]}>
        {editing ? <>Meetup details are visible to members of {community.name}.</> : <>Members of {community.name} will see it and can reply.</>}
      </PageHeader>
      <InlineError className="meetup-page-error">{refreshError}</InlineError>
      {!canEdit && <p role="status" className="hint">This meetup can no longer be edited. Your draft is still here.</p>}
      {unsavable && <p role="status" className="hint">{cannotWorkOut}, so it can’t save this Meetup. Try an up-to-date browser.</p>}
      {latest && (stale || action.conflict) && <section className="panel stack-tight meetup-review" aria-label="Latest meetup details">
        <SectionHeading><h2>Review the Latest Meetup</h2></SectionHeading>
        <MeetupStatus meetup={latest} />
        <p className="reading-text">{latest.title}</p>
        <MeetupTime meetup={latest} />
        {latest.location && <p className="reading-text">{latest.location}</p>}
        {latest.meetingUrl && <p className="reading-text">{latest.meetingUrl}</p>}
        {latest.arrivalNote && <p className="reading-text">{latest.arrivalNote}</p>}
        {latest.description && <p className="reading-text">{latest.description}</p>}
        <p className="hint">{stale
          ? "Review the latest details before applying your changes. Your draft is still below."
          : "Refresh to check for changes before trying again."}</p>
      </section>}
      <form ref={form} className="form-stack meetup-form meetup-form--open" onSubmit={submit} aria-busy={pending} data-release-editing={unsaved || undefined} noValidate>
        {idea && <Notice label="From Activity Ideas" className="stack-tight">
          <p><Link to="/c/$slug/meetups/ideas/$ideaId" params={{ ...params, ideaId: idea.id }}>{idea.title}</Link></p>
          <p className="hint">Proposing this meetup closes the idea. Everyone will need to RSVP separately.</p>
        </Notice>}
        {series?.canEditFollowing && <MeetupScope action="edit" following={editFollowing} disabled={disabled || action.uncertain}
          onChange={(future) => {
            clearImpact();
            setFollowing(future);
            if (future) setDraft((current) => ({
              ...current, mode: base.draft.mode, meetingUrl: base.draft.meetingUrl,
              ...(current.planningZone === base.draft.planningZone ? {} : {
                planningZone: base.draft.planningZone, date: base.draft.date, time: base.draft.time, utcOffsetMinutes: base.draft.utcOffsetMinutes,
              }),
              ...(current.mode !== base.draft.mode ? { location: base.draft.location, arrivalNote: base.draft.arrivalNote } : {}),
            }));
          }} />}
        <fieldset className="form-stack meetup-fieldset meetup-form-sections" disabled={action.uncertain}>
        <section className="form-stack" aria-labelledby="meetup-what-heading">
          <SectionHeading><h2 id="meetup-what-heading">What</h2></SectionHeading>
          <Field label="Title" error={fieldError("title")} controlProps={{ name: "title", value: draft.title, maxLength: 120,
            required: true, disabled, onChange: (event) => change({ title: event.target.value }) }} />
          <Field as="textarea" label="Description (optional)" error={fieldError("description")} controlProps={{ name: "description",
            value: draft.description, maxLength: 3_000, disabled, placeholder: "What should people know or bring?",
            onChange: (event) => change({ description: event.target.value }) }} />
        </section>
        {canReschedule && <>
          <section className="form-stack" aria-labelledby="meetup-when-heading">
            <SectionHeading><h2 id="meetup-when-heading">When</h2></SectionHeading>
            <SuggestedTimeCards communityId={community.id} initial={suggestedTimes} planningZone={draft.planningZone} disabled={disabled} start={localStart}
              onChoose={(suggested) => changeStart(splitStart(suggested))} />
            <div className="stack-tight">
              <div className="meetup-start">
                <Field label="Date" error={fieldError("date")} controlProps={{ name: "date", type: "date", value: draft.date, required: true, disabled,
                  ...startError, onChange: (event) => changeStart({ date: event.target.value }) }} />
                <Field label="Starts" error={startProblem ?? fieldError("time")} controlProps={{ name: "time", type: "time", value: draft.time, required: true, disabled,
                  ...startError, onChange: (event) => changeStart({ time: event.target.value }) }} />
              </div>
              <InlineError id={startErrorId}>{fieldError("localStart")}</InlineError>
            </div>
            <WhichTimeField options={timeOptions} value={draft.utcOffsetMinutes} error={fieldError("utcOffsetMinutes")} disabled={disabled}
              name="utcOffsetMinutes" onChange={(utcOffsetMinutes) => change({ utcOffsetMinutes })} />
            <DurationField value={draft.durationMinutes} error={fieldError("durationMinutes")} disabled={disabled}
              onChange={(durationMinutes) => change({ durationMinutes })} />
            <WholeMeetup fit={fit} hint={plannedAt ? "Enter 1 to 1,440 minutes." : summaryHint} />
            <div className="panel meetup-rows">
              {offerRepeat && <SheetRow label="Repeat" value={repeatLabel} error={fieldError("frequency") ?? fieldError("monthlyPosition")} disabled={disabled}
                sheetId={repeatSheetId} open={sheet === "repeat"} controlRef={repeatRow} onOpen={() => setSheet("repeat")} />}
              <SheetRow label="Time zone" value={[timeZoneCity(draft.planningZone), timeZoneNote(draft.planningZone, community.timeZone)].filter(Boolean).join(", ")}
                error={startProblem ? undefined : zoneProblem ?? fieldError("planningZone")} disabled={disabled || editFollowing} sheetId={zoneSheetId} open={sheet === "zone"}
                controlRef={zoneRow} onOpen={() => setSheet("zone")} />
            </div>
            {editFollowing && series && <p className="hint">The series repeats in {timeZoneCity(series.planningZone)} time.</p>}
            {(standing || showEndDate) && <div className="meetup-fields">
              <Field as="select" label="Series ends" error={endDate === null ? fieldError("endDate") : undefined} controlProps={{
                name: "seriesEnding", value: endDate === null ? "never" : "date", disabled,
                onChange: (event) => {
                  clearImpact();
                  setEndDraft(event.target.value === "never" ? null : series?.endDate ?? "");
                },
                children: <><option value="never">Never</option><option value="date">On a date</option></>,
              }} />
              {endDateField}
            </div>}
          </section>
          <section className="form-stack" aria-labelledby="meetup-where-heading">
            <SectionHeading><h2 id="meetup-where-heading">Where</h2></SectionHeading>
            <div className="stack-tight meetup-mode">
              <Segmented label="How people take part" value={draft.mode} options={modeChoices} disabled={disabled || editFollowing}
                onChange={(mode) => change({ mode })} />
              <InlineError>{fieldError("mode")}</InlineError>
            </div>
            {draft.mode !== "online" && <Field label="Location" error={fieldError("location")} controlProps={{ name: "location", value: draft.location,
              maxLength: 300, required: true, disabled, placeholder: "Place or address", onChange: (event) => change({ location: event.target.value }) }} />}
            {draft.mode !== "in-person" && <Field label="Meeting URL" error={fieldError("meetingUrl")} controlProps={{ name: "meetingUrl", type: "url",
              value: draft.meetingUrl, maxLength: 2048, required: true, disabled: disabled || editFollowing, onChange: (event) => change({ meetingUrl: event.target.value }) }} />}
            {draft.mode !== "online" && <Field as="textarea" label="Arrival note (optional)" error={fieldError("arrivalNote")}
              hint="Tell members how to find the group, such as where you will sit. Everyone who can see this Meetup can read it."
              controlProps={{ name: "arrivalNote", value: draft.arrivalNote, rows: 3, maxLength: arrivalNoteMaxLength, disabled,
                onChange: (event) => change({ arrivalNote: event.target.value }) }} />}
          </section>
        </>}
        {editFollowing && <p className="hint">Use Only this meetup to change how people take part, the time zone, or the meeting link.</p>}
        {editing && canReschedule && !series && <div role="status">
          {scheduleEdit ? <Notice label="New replies needed"><p>
            {yesMayCarry(draft, base.draft)
              ? "Saving this time change will return the meetup to Proposed. Some Yes replies may be kept. Other members will need to RSVP again."
              : "Saving these schedule or joining changes will return the meetup to Proposed. Members will need to RSVP again."}
          </p></Notice>
            : noteEdit ? <Notice label="Replies kept"><p>Members who replied will see that the arrival note changed. Their replies are kept.</p></Notice>
            : <p className="hint">Changes to the schedule or joining details can require fresh replies. Title, description, and arrival note changes keep replies.</p>}
        </div>}
        {editing && !canReschedule && <p className="hint">This edit is limited to the title and description.</p>}
        </fieldset>
        {reviewed && <MeetupSeriesEditReview review={reviewed.impact} following={editFollowing} />}
        {proposalReview && <MeetupSeriesProposalReview input={proposalReview.input} review={proposalReview.schedule} disabled={pending || action.uncertain} />}
        <Tray label={editing ? "Save this meetup" : "Propose this meetup"} className="meetup-tray">
          <InlineError>{action.status.message || preview.status.message}</InlineError>
          {action.uncertain && <p className="hint">The save may have gone through. Try the same save again to check.</p>}
          <div className="meetup-tray-row">
            <p id={summaryId} className="meetup-tray-summary">{planned ? <><strong>{standing ? `${repeatLabel} from ${planned.day}` : planned.day}</strong>{" "}<span className="meta">{planned.time} · {modeLabels[draft.mode]}</span></>
              : <span className="hint">{summaryHint}</span>}
              {fit.state.status !== "idle" && <span className="meta meetup-tray-fit">
                {fit.data ? windowSummary(fit.data) : fit.state.status === "error" ? "Availability unavailable" : null}
              </span>}
            </p>
            <div className="row">
              {idea && !saved && <Button asChild variant="quiet"><Link to="/c/$slug/meetups/ideas/$ideaId" params={{ ...params, ideaId: idea.id }}>Cancel</Link></Button>}
              {saved && <Link to="/c/$slug/meetups/$meetupId" params={{ ...params, meetupId: saved }}>View meetup</Link>}
              {latest && (stale || series && action.conflict) && canEdit && !action.uncertain && <Button type="button" variant="secondary"
                disabled={refreshing || pending} onClick={() => review(latest)}>{stale ? "Use latest version with my changes" : "Review changes again"}</Button>}
              {(reviewed || proposalReview) && !action.uncertain && <Button type="button" variant="secondary" disabled={pending} onClick={keepEditing}>Keep editing</Button>}
              <Button type="submit" aria-describedby={summaryId} pending={pending} disabled={refreshing || !!refreshError || (!action.uncertain
                && (disabled || stale || action.conflict || !!reviewed && !reviewed.impact.dates.length && !reviewed.impact.ruleChanged))}>
                {series ? reviewed || action.uncertain ? "Apply changes" : "Review changes"
                  : standing ? proposalReview ? `Propose ${repeat} meetups` : "Review dates" : editing ? "Save changes" : "Propose meetup"}
              </Button>
            </div>
          </div>
        </Tray>
      </form>
      {/* Outside the form, so nothing in them submits it. */}
      {sheet === "repeat" && <Sheet title="Repeat" id={repeatSheetId} opener={repeatRow} onClose={() => setSheet(undefined)}>
        <ul className="sheet-rows">{repeatChoices.map(({ frequency, position, label }) => <li key={label}>
          <button type="button" aria-pressed={repeat === frequency && (position === undefined || position === monthlyPosition)} onClick={() => {
            clearImpact();
            setRepeat(frequency);
            if (position !== undefined) setMonthlyLast(position === -1);
            setSheet(undefined);
          }}>{label}</button>
        </li>)}</ul>
        {!monthlyPositions.length && <p className="hint">Add a date to repeat monthly.</p>}
      </Sheet>}
      {sheet === "zone" && <TimeZoneSheet value={draft.planningZone} communityZone={community.timeZone} savedZone={base.draft.planningZone} id={zoneSheetId} opener={zoneRow}
        onClose={() => setSheet(undefined)} onChoose={(chosen) => {
          // The saved zone may have an older name. Choosing the same zone is no change, so nobody has to reply again,
          // unless this browser cannot use that name.
          const planningZone = [draft.planningZone, base.draft.planningZone].find((zone) => sameTimeZone(zone, chosen) && knowsTimeZone(zone)) ?? chosen;
          if (planningZone !== draft.planningZone) {
            // A suggested start that had no wall time in the saved zone fills in once there is a zone to read it in.
            if (suggestedStart && canReschedule && !draft.date && !draft.time) {
              change(startingAt({ ...draft, planningZone, utcOffsetMinutes: null }, suggestedStart));
            } else changeStart({ planningZone });
          }
          setSheet(undefined);
        }} />}
    </>
  );
}
