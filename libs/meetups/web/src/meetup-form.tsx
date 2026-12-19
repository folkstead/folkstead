import { Link, useRouter } from "@tanstack/react-router";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { z } from "zod";
import type { Community } from "@folkstead/contracts/community";
import type { ActivityIdea } from "@folkstead/contracts/activity-idea";
import {
  arrivalNoteMaxLength, createMeetupSchema, meetupDetailSchema, meetupModeSchema, meetupSeriesEditPreviewSchema, meetupSeriesEditSchema,
  meetupSeriesFrequencySchema, meetupSeriesProposalPreviewSchema, meetupSeriesProposalSchema,
  meetupTimeOptions, meetupWallTime, updateMeetupSchema,
} from "@folkstead/contracts/meetup";
import type {
  CreateMeetup, MeetupDetail, MeetupSeriesEdit, MeetupSeriesEditPreview, MeetupSeriesProposal, MeetupSeriesProposalPreview,
} from "@folkstead/contracts/meetup";
import { Button, Field, InlineError, Notice, PageHeader, SectionHeading } from "@folkstead/ui/controls";
import { meetupAncestors } from "./meetup-ancestors";
import { accessDenied, api, ApiError, jsonPost, NoticeContext, UnsavedContext, UpdateNotice, useAction, useLivePage, useUnsaved } from "#platform/web";
import { SuggestedTimes } from "#usual-times/web";
import { MeetupStatus, MeetupTime, modeLabels, nextMeetupTime } from "./meetup-time";
import { meetupPath, useMeetupResource, useMeetupWrite } from "./resource";
import { resolvedOffset, timeProblem, WhichTimeField } from "./time-choice";
import { ideaAncestors, ideasPath } from "./activity-ideas-links";
import { MeetupScope } from "./meetup-scope";
import { MeetupSeriesEditReview } from "./meetup-series-edit-review";
import { MeetupSeriesProposalReview } from "./meetup-series-proposal-review";

type Draft = Omit<CreateMeetup, "durationMinutes" | "utcOffsetMinutes"> & {
  durationMinutes: string;
  utcOffsetMinutes: number | null;
};

/** Use the community zone for a new draft without a suggested time. */
function makeDraft(communityZone: string, meetup?: MeetupDetail, source?: MeetupDetail, idea?: ActivityIdea): Draft {
  if (!meetup) {
    const suggested = source && nextMeetupTime(source);
    return {
      title: idea?.title ?? source?.title ?? "", description: idea?.description ?? source?.description ?? "",
      localStart: suggested?.localStart ?? "", planningZone: suggested?.planningZone ?? communityZone, utcOffsetMinutes: null,
      durationMinutes: String(source?.durationMinutes ?? 60), mode: source?.mode ?? "in-person", location: "", meetingUrl: "",
      arrivalNote: source?.arrivalNote ?? "",
    };
  }
  const { title, description, planningZone, startAt, durationMinutes, mode, location, meetingUrl, arrivalNote } = meetup;
  const localStart = meetupWallTime(startAt, planningZone);
  const utcOffsetMinutes = meetupTimeOptions(localStart, planningZone)
    .find((option) => Date.parse(option.startAt) === Date.parse(startAt))?.utcOffsetMinutes ?? null;
  return { title, description, planningZone, localStart, utcOffsetMinutes, durationMinutes: String(durationMinutes), mode, location, meetingUrl, arrivalNote };
}

function scheduleChanged(draft: Draft, base: Draft) {
  return draft.localStart !== base.localStart || draft.planningZone.trim() !== base.planningZone
    || (draft.utcOffsetMinutes !== null && draft.utcOffsetMinutes !== base.utcOffsetMinutes)
    || Number(draft.durationMinutes) !== Number(base.durationMinutes)
    || draft.mode !== base.mode || (draft.mode !== "online" && draft.location.trim() !== base.location)
    || (draft.mode !== "in-person" && draft.meetingUrl.trim() !== base.meetingUrl);
}

/** A new time or length on the same day can keep some Yes replies. The server decides which, and never says why. */
function yesMayCarry(draft: Draft, base: Draft) {
  return draft.localStart.slice(0, 10) === base.localStart.slice(0, 10) && draft.planningZone.trim() === base.planningZone
    && draft.mode === base.mode && (draft.mode === "online" || draft.location.trim() === base.location)
    && (draft.mode === "in-person" || draft.meetingUrl.trim() === base.meetingUrl);
}

/** The arrival note alone tells members who replied without asking them to reply again. */
function arrivalNoteChanged(draft: Draft, base: Draft) {
  return (draft.mode === "online" ? "" : draft.arrivalNote.trim()) !== base.arrivalNote;
}

export function EditMeetup({ community, initial }: { community: Community; initial: MeetupDetail }) {
  const resource = useMeetupResource(initial, meetupPath(community.id, initial.id), meetupDetailSchema);
  // Replies do not change what the form edits, so only a new version of the Meetup is announced.
  const { report } = useLivePage("meetups", resource, (fresh, shown) => fresh.version !== shown.version);
  if (resource.unavailable) return <PageHeader title="This page is unavailable.">It may have been removed, or you may not have access to it.</PageHeader>;
  return <UnsavedContext.Provider value={report}>
    <MeetupForm community={community} latest={resource.data} refresh={resource.refresh}
      refreshing={resource.refreshing} refreshError={resource.refreshError} denyAccess={resource.denyAccess} />
    <UpdateNotice message="This meetup was updated." resource={resource} />
  </UnsavedContext.Provider>;
}

export function MeetupForm({ community, latest, source, idea, refresh, refreshing = false, refreshError = "", denyAccess }: {
  community: Community;
  latest?: MeetupDetail;
  /** A completed Meetup that seeds a new proposal. */
  source?: MeetupDetail;
  idea?: ActivityIdea;
  refresh?: () => Promise<void>;
  refreshing?: boolean;
  refreshError?: string;
  denyAccess?: () => Promise<void>;
}) {
  const [base, setBase] = useState(() => ({ draft: makeDraft(community.timeZone, latest, source, idea), version: latest?.version }));
  const [draft, setDraft] = useState(base.draft);
  const [saved, setSaved] = useState<string>();
  const [following, setFollowing] = useState(false);
  const [endDraft, setEndDraft] = useState<string | null>();
  const [repeat, setRepeat] = useState<"none" | MeetupSeriesProposal["frequency"]>("none");
  const [reviewed, setReviewed] = useState<{ input: MeetupSeriesEdit; impact: MeetupSeriesEditPreview }>();
  const [proposalReview, setProposalReview] = useState<{ input: MeetupSeriesProposal; schedule: MeetupSeriesProposalPreview }>();
  const form = useRef<HTMLFormElement>(null);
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
  const disabled = !canEdit || !!saved || pending;
  const unsaved = !saved && (pending || endChanged || standing || scheduleChanged(draft, base.draft) || arrivalNoteChanged(draft, base.draft) || draft.title !== base.draft.title || draft.description !== base.draft.description);
  const timeOptions = useMemo(() =>
    meetupTimeOptions(draft.localStart, draft.planningZone.trim()), [draft.localStart, draft.planningZone]);
  const selectedOffset = resolvedOffset(timeOptions, draft.utcOffsetMinutes);
  const fieldError = (name: string) => action.status.fields[name]?.[0] ?? preview.status.fields[name]?.[0];
  const invalidDraft = standing && (Object.keys(action.status.fields).length > 0 || Object.keys(preview.status.fields).length > 0);
  useEffect(() => {
    if (invalidDraft && !pending) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [invalidDraft, pending]);

  function clearImpact() {
    setReviewed(undefined);
    setProposalReview(undefined);
    preview.setStatus({ message: "", fields: {} });
    if (standing) action.acknowledge();
  }

  function keepEditing() {
    clearImpact();
    if (standing) form.current?.querySelector<HTMLSelectElement>('select[name="frequency"]')?.focus();
  }

  function change<K extends keyof Draft>(key: K, value: Draft[K]) {
    clearImpact();
    setDraft((current) => ({
      ...current, [key]: value,
      ...(key === "localStart" || key === "planningZone" ? { utcOffsetMinutes: null } : {}),
    }));
  }

  function review(meetup: MeetupDetail) {
    clearImpact();
    const next = makeDraft(community.timeZone, meetup);
    const original = base.draft;
    const timeChanged = draft.localStart !== original.localStart || draft.planningZone.trim() !== original.planningZone
      || (draft.utcOffsetMinutes !== null && draft.utcOffsetMinutes !== original.utcOffsetMinutes);
    const modeChanged = draft.mode !== original.mode;
    const keepTime = canReschedule && timeChanged;
    setDraft({
      localStart: keepTime ? draft.localStart : next.localStart,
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
    const schedule = canReschedule ? draft : base.draft;
    const offset = canReschedule ? selectedOffset : base.draft.utcOffsetMinutes;
    const problem = timeProblem({ localStart: draft.localStart, planningZone: draft.planningZone.trim(), options: timeOptions, offset });
    const timeFields: Record<string, string[]> = problem ? { [problem.field]: [problem.message] } : {};
    // Check the time and every other field together, so one submit reports every problem.
    const input = {
      ...schedule, title: draft.title, description: draft.description,
      durationMinutes: Number(schedule.durationMinutes), utcOffsetMinutes: offset ?? 0,
      location: schedule.mode === "online" ? "" : schedule.location,
      meetingUrl: schedule.mode === "in-person" ? "" : schedule.meetingUrl,
      arrivalNote: schedule.mode === "online" ? "" : schedule.arrivalNote,
    };
    const { proposing, result } = standing
      ? { proposing: true as const, result: meetupSeriesProposalSchema.safeParse({ ...input, frequency: repeat, endDate }) }
      : { proposing: false as const, result: editing
        ? updateMeetupSchema.safeParse({ ...input, expectedVersion: base.version }) : createMeetupSchema.safeParse(input) };
    if (!result.success || Object.keys(timeFields).length) {
      const schemaFields: Record<string, string[]> = result.success ? {} : z.flattenError(result.error).fieldErrors;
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

  const endDateField = endDate !== null && <Field label="End date" error={fieldError("endDate")} hint="The series can meet on this date."
    controlProps={{ name: "endDate", value: endDate, type: "date", disabled, required: true,
      ...(standing ? { min: draft.localStart.slice(0, 10) } : {}),
      onChange: (event) => {
        clearImpact();
        setEndDraft(event.target.value);
      } }} />;

  return (
    <>
      {refresh && <div className="page-toolbar">
        <Button variant="quiet" pending={refreshing} onClick={() => void refresh()}>Refresh</Button>
      </div>}
      <PageHeader eyebrow={community.name} title={editing ? "Edit Meetup" : "Propose a Meetup"}
        ancestors={idea ? ideaAncestors(community.slug, true) : meetupAncestors(community.slug, latest ?? source)}>
        Meetup details are visible to members of {community.name}.
      </PageHeader>
      <InlineError className="meetup-page-error">{refreshError}</InlineError>
      {!canEdit && <p role="status" className="hint">This meetup can no longer be edited. Your draft is still here.</p>}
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
        {(stale || series && action.conflict) && canEdit && !action.uncertain && <div><Button variant="secondary" disabled={refreshing || pending}
          onClick={() => review(latest)}>{stale ? "Use latest version with my changes" : "Review changes again"}</Button></div>}
      </section>}
      <form ref={form} className="panel form-stack meetup-form" onSubmit={submit} aria-busy={pending} data-release-editing={unsaved || undefined} noValidate>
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
                planningZone: base.draft.planningZone, localStart: base.draft.localStart, utcOffsetMinutes: base.draft.utcOffsetMinutes,
              }),
              ...(current.mode !== base.draft.mode ? { location: base.draft.location, arrivalNote: base.draft.arrivalNote } : {}),
            }));
          }} />}
        <fieldset className="form-stack meetup-fieldset" disabled={action.uncertain}>
        <section className="form-stack meetup-form-group" aria-labelledby="meetup-what-heading">
          <SectionHeading><h2 id="meetup-what-heading">What</h2></SectionHeading>
          <Field label="Title" error={fieldError("title")} controlProps={{ name: "title", value: draft.title, maxLength: 120,
            required: true, disabled, onChange: (event) => change("title", event.target.value) }} />
          <Field as="textarea" label="Description" error={fieldError("description")} controlProps={{ name: "description",
            value: draft.description, maxLength: 3_000, disabled, onChange: (event) => change("description", event.target.value) }} />
        </section>
        {canReschedule && <>
          <section className="form-stack meetup-form-group" aria-labelledby="meetup-when-heading">
            <SectionHeading><h2 id="meetup-when-heading">When</h2></SectionHeading>
            <SuggestedTimes communityId={community.id} planningZone={draft.planningZone} disabled={disabled} actionLabel="Use"
              usedStarts={[draft.localStart]} onUse={(localStart, label) => {
                change("localStart", localStart);
                return label + " filled in. You can change the time.";
              }} />
            <div className="meetup-fields">
              <Field label="Date and time" error={fieldError("localStart")} controlProps={{ name: "localStart",
                type: "datetime-local", value: draft.localStart, required: true, disabled, onChange: (event) => change("localStart", event.target.value) }} />
              <Field label="Duration (minutes)" error={fieldError("durationMinutes")} controlProps={{ name: "durationMinutes", type: "number",
                min: 1, max: 1440, value: draft.durationMinutes, required: true, disabled, onChange: (event) => change("durationMinutes", event.target.value) }} />
            </div>
            <Field label="Planning zone" hint={editFollowing ? `The series repeats in ${series?.planningZone}.`
              : offerRepeat ? `The community time zone is ${community.timeZone}.` : "Use a city-based zone such as America/Los_Angeles."} error={fieldError("planningZone")}
              controlProps={{ name: "planningZone", value: draft.planningZone, maxLength: 100,
                required: true, disabled: disabled || editFollowing, onChange: (event) => change("planningZone", event.target.value) }} />
            <WhichTimeField options={timeOptions} value={draft.utcOffsetMinutes} error={fieldError("utcOffsetMinutes")} disabled={disabled}
              name="utcOffsetMinutes" onChange={(offset) => change("utcOffsetMinutes", offset)} />
            {(offerRepeat || showEndDate) && <div className="meetup-fields">
              {offerRepeat && <Field as="select" label="Repeat" error={fieldError("frequency")} controlProps={{
                name: "frequency", value: repeat, disabled,
                onChange: (event) => {
                  const frequency = meetupSeriesFrequencySchema.safeParse(event.target.value);
                  clearImpact();
                  setRepeat(frequency.success ? frequency.data : "none");
                },
                children: <><option value="none">Does not repeat</option><option value="daily">Daily</option><option value="weekly">Weekly</option></>,
              }} />}
              {(standing || showEndDate) && <Field as="select" label="Series ends" error={endDate === null ? fieldError("endDate") : undefined} controlProps={{
                name: "seriesEnding", value: endDate === null ? "never" : "date", disabled,
                onChange: (event) => {
                  clearImpact();
                  setEndDraft(event.target.value === "never" ? null : series?.endDate ?? "");
                },
                children: <><option value="never">Never</option><option value="date">On a date</option></>,
              }} />}
              {showEndDate && endDateField}
            </div>}
            {standing && endDateField && <div className="meetup-fields">{endDateField}</div>}
          </section>
          <section className="form-stack meetup-form-group" aria-labelledby="meetup-where-heading">
            <SectionHeading><h2 id="meetup-where-heading">Where</h2></SectionHeading>
            <Field as="select" label="Participation mode" error={fieldError("mode")} controlProps={{
              name: "mode", value: draft.mode, disabled: disabled || editFollowing,
              onChange: (event) => {
                const mode = meetupModeSchema.safeParse(event.target.value);
                if (mode.success) change("mode", mode.data);
              },
              children: meetupModeSchema.options.map((mode) => <option key={mode} value={mode}>{modeLabels[mode]}</option>),
            }} />
            {draft.mode !== "online" && <Field label="Location" error={fieldError("location")} controlProps={{ name: "location", value: draft.location,
              maxLength: 300, required: true, disabled, onChange: (event) => change("location", event.target.value) }} />}
            {draft.mode !== "in-person" && <Field label="Meeting URL" error={fieldError("meetingUrl")} controlProps={{ name: "meetingUrl", type: "url",
              value: draft.meetingUrl, maxLength: 2048, required: true, disabled: disabled || editFollowing, onChange: (event) => change("meetingUrl", event.target.value) }} />}
            {draft.mode !== "online" && <Field as="textarea" label="Arrival note (optional)" error={fieldError("arrivalNote")}
              hint="Tell members how to find the group, such as where you will sit. Everyone who can see this Meetup can read it."
              controlProps={{ name: "arrivalNote", value: draft.arrivalNote, rows: 3, maxLength: arrivalNoteMaxLength, disabled,
                onChange: (event) => change("arrivalNote", event.target.value) }} />}
          </section>
        </>}
        {editFollowing && <p className="hint">Use Only this meetup to change the participation mode, planning zone, or meeting link.</p>}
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
        <InlineError>{action.status.message || preview.status.message}</InlineError>
        {action.uncertain && <p className="hint">The save may have gone through. Try the same save again to check.</p>}
        <div className={standing ? "row meetup-proposal-actions" : "row"}>
          <Button type="submit" pending={pending} disabled={refreshing || !!refreshError || (!action.uncertain
            && (disabled || stale || action.conflict || !!reviewed && !reviewed.impact.dates.length && !reviewed.impact.ruleChanged))}>
            {series ? reviewed || action.uncertain ? "Apply changes" : "Review changes"
              : standing ? proposalReview ? `Propose ${repeat} meetups` : "Review dates" : editing ? "Save changes" : "Propose meetup"}
          </Button>
          {(reviewed || proposalReview) && !action.uncertain && <Button type="button" variant="secondary" disabled={pending} onClick={keepEditing}>Keep editing</Button>}
          {idea && !saved && <Button asChild variant="quiet"><Link to="/c/$slug/meetups/ideas/$ideaId" params={{ ...params, ideaId: idea.id }}>Cancel</Link></Button>}
          {saved && <Link to="/c/$slug/meetups/$meetupId" params={{ ...params, meetupId: saved }}>View meetup</Link>}
        </div>
      </form>
    </>
  );
}
