import { Link, useRouter } from "@tanstack/react-router";
import { useContext, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { z } from "zod";
import type { Community } from "../../../../../libs/contracts/src/community";
import { createMeetupSchema, meetupDetailSchema, meetupModeSchema, meetupTimeOptions, updateMeetupSchema } from "../../../../../libs/contracts/src/meetup";
import type { CreateMeetup, MeetupDetail } from "../../../../../libs/contracts/src/meetup";
import { BackLink, Button, Field, PageHeader } from "../../../../../libs/ui/src/controls";
import { NoticeContext } from "../../state";
import { localZone, MeetupStatus, MeetupTime, modeLabels, wallTime } from "./meetup-time";
import { meetupPath, useMeetupResource, useMeetupWrite } from "./resource";

type Draft = Omit<CreateMeetup, "durationMinutes" | "utcOffsetMinutes"> & {
  durationMinutes: string;
  utcOffsetMinutes: number | null;
};

function makeDraft(meetup?: MeetupDetail, source?: MeetupDetail): Draft {
  if (!meetup) return {
    title: source?.title ?? "", description: source?.description ?? "", localStart: "", planningZone: localZone(), utcOffsetMinutes: null,
    durationMinutes: String(source?.durationMinutes ?? 60), mode: source?.mode ?? "in-person", location: "", meetingUrl: "",
  };
  const { title, description, planningZone, startAt, durationMinutes, mode, location, meetingUrl } = meetup;
  const localStart = wallTime(startAt, planningZone);
  const utcOffsetMinutes = meetupTimeOptions(localStart, planningZone)
    .find((option) => Date.parse(option.startAt) === Date.parse(startAt))?.utcOffsetMinutes ?? null;
  return { title, description, planningZone, localStart, utcOffsetMinutes, durationMinutes: String(durationMinutes), mode, location, meetingUrl };
}

function scheduleChanged(draft: Draft, base: Draft) {
  return draft.localStart !== base.localStart || draft.planningZone.trim() !== base.planningZone
    || (draft.utcOffsetMinutes !== null && draft.utcOffsetMinutes !== base.utcOffsetMinutes)
    || Number(draft.durationMinutes) !== Number(base.durationMinutes)
    || draft.mode !== base.mode || (draft.mode !== "online" && draft.location.trim() !== base.location)
    || (draft.mode !== "in-person" && draft.meetingUrl.trim() !== base.meetingUrl);
}

function validZone(zone: string) {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch (error) {
    if (error instanceof RangeError) return false;
    throw error;
  }
}

function offsetLabel(minutes: number) {
  const absolute = Math.abs(minutes);
  return "UTC" + (minutes < 0 ? "−" : "+") + String(Math.floor(absolute / 60)).padStart(2, "0")
    + ":" + String(absolute % 60).padStart(2, "0");
}

export function EditMeetup({ community, initial }: { community: Community; initial: MeetupDetail }) {
  const resource = useMeetupResource(initial, meetupPath(community.id, initial.id), meetupDetailSchema);
  if (resource.unavailable) return <PageHeader title="This page is unavailable.">It may have been removed, or you may not have access to it.</PageHeader>;
  return <MeetupForm community={community} latest={resource.data} refresh={resource.refresh}
    refreshing={resource.refreshing} refreshError={resource.refreshError} denyAccess={resource.denyAccess} />;
}

export function MeetupForm({ community, latest, source, refresh, refreshing = false, refreshError = "", denyAccess }: {
  community: Community;
  latest?: MeetupDetail;
  /** A completed Meetup whose title, description, duration, and mode seed a new proposal. */
  source?: MeetupDetail;
  refresh?: () => Promise<void>;
  refreshing?: boolean;
  refreshError?: string;
  denyAccess?: () => Promise<void>;
}) {
  const [base, setBase] = useState(() => ({ draft: makeDraft(latest, source), version: latest?.version }));
  const [draft, setDraft] = useState(base.draft);
  const [saved, setSaved] = useState<string>();
  const action = useMeetupWrite(denyAccess);
  const router = useRouter();
  const notice = useContext(NoticeContext);
  const params = { slug: community.slug };
  const editing = !!latest;
  const back = latest ?? source;
  const stale = latest?.version !== base.version;
  const canEdit = latest?.canEdit ?? true;
  const canReschedule = latest?.canReschedule ?? true;
  const scheduleEdit = canReschedule && scheduleChanged(draft, base.draft);
  const disabled = !canEdit || !!saved || action.pending;
  const unsaved = !saved && (action.pending || scheduleChanged(draft, base.draft) || draft.title !== base.draft.title || draft.description !== base.draft.description);
  const timeOptions = useMemo(() =>
    meetupTimeOptions(draft.localStart, draft.planningZone.trim()), [draft.localStart, draft.planningZone]);
  const selectedOffset = timeOptions.length === 1 ? timeOptions[0]?.utcOffsetMinutes : draft.utcOffsetMinutes ?? undefined;
  const fieldError = (name: string) => action.status.fields[name]?.[0];

  function change<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((current) => ({
      ...current, [key]: value,
      ...(key === "localStart" || key === "planningZone" ? { utcOffsetMinutes: null } : {}),
    }));
  }

  function review(meetup: MeetupDetail) {
    const next = makeDraft(meetup);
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
      durationMinutes: canReschedule && draft.durationMinutes !== original.durationMinutes ? draft.durationMinutes : next.durationMinutes,
      title: draft.title !== original.title ? draft.title : next.title,
      description: draft.description !== original.description ? draft.description : next.description,
    });
    setBase({ draft: next, version: meetup.version });
    action.acknowledge();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (action.pending || refreshing || refreshError) return;
    if (action.uncertain) {
      void action.retry();
      return;
    }
    if (disabled || stale || action.conflict) return;
    const schedule = canReschedule ? draft : base.draft;
    const offset = canReschedule ? selectedOffset : base.draft.utcOffsetMinutes;
    const timeFields: Record<string, string[]> = offset !== undefined && offset !== null ? {}
      : !validZone(draft.planningZone.trim())
        ? { planningZone: ["Enter a valid IANA time zone, such as America/Los_Angeles."] }
        : timeOptions.length > 1
          ? { utcOffsetMinutes: ["Choose which occurrence of this time you mean."] }
          : { localStart: [draft.localStart ? "This time does not exist in the planning zone." : "Enter a date and time."] };
    // Check the time and every other field together, so one submit reports every problem.
    const input = {
      ...schedule, title: draft.title, description: draft.description,
      durationMinutes: Number(schedule.durationMinutes), utcOffsetMinutes: offset ?? 0,
      location: schedule.mode === "online" ? "" : schedule.location,
      meetingUrl: schedule.mode === "in-person" ? "" : schedule.meetingUrl,
    };
    const result = editing
      ? updateMeetupSchema.safeParse({ ...input, expectedVersion: base.version })
      : createMeetupSchema.safeParse(input);
    if (!result.success || Object.keys(timeFields).length) {
      const schemaFields: Record<string, string[]> = result.success ? {} : z.flattenError(result.error).fieldErrors;
      action.setStatus({ message: "Check the highlighted fields.", fields: { ...schemaFields, ...timeFields } });
      return;
    }
    void action.write(meetupPath(community.id, latest?.id), editing ? "PATCH" : "POST", result.data, async (id) => {
      setSaved(id);
      notice(editing ? "Meetup updated." : "Meetup proposed.");
      await router.navigate({ to: "/c/$slug/meetups/$meetupId", params: { ...params, meetupId: id }, replace: true });
    }, refresh);
  }

  return (
    <>
      <div className="page-toolbar">
        <BackLink>{back
          ? <Link to="/c/$slug/meetups/$meetupId" params={{ ...params, meetupId: back.id }}>Back to Meetup</Link>
          : <Link to="/c/$slug/meetups" params={params} search={{ view: "upcoming" }}>Back to Meetups</Link>}</BackLink>
        {refresh && <Button variant="quiet" disabled={refreshing} aria-busy={refreshing} onClick={() => void refresh()}>Refresh</Button>}
      </div>
      <PageHeader eyebrow={community.name} title={editing ? "Edit Meetup" : "Propose a Meetup"}>
        Meetup details are visible to members of {community.name}.
      </PageHeader>
      {refreshError && <p role="alert" className="error meetup-page-error">{refreshError}</p>}
      {!canEdit && <p role="status" className="hint">This meetup can no longer be edited. Your draft is still here.</p>}
      {latest && (stale || action.conflict) && <section className="panel stack-tight meetup-review" aria-label="Latest meetup details">
        <h2>Review the Latest Meetup</h2>
        <MeetupStatus meetup={latest} />
        <p className="reading-text">{latest.title}</p>
        {latest.description && <p className="reading-text hint">{latest.description}</p>}
        <MeetupTime meetup={latest} />
        {latest.location && <p className="reading-text">{latest.location}</p>}
        {latest.meetingUrl && <p className="reading-text">{latest.meetingUrl}</p>}
        <p className="hint">{stale
          ? "Review the latest details before applying your changes. Your draft is still below."
          : "Refresh to check for changes before trying again."}</p>
        {stale && canEdit && !action.uncertain && <div><Button variant="secondary" disabled={refreshing || action.pending}
          onClick={() => review(latest)}>Use latest version with my changes</Button></div>}
      </section>}
      <form className="panel form-stack meetup-form" onSubmit={submit} aria-busy={action.pending} data-release-editing={unsaved || undefined} noValidate>
        <fieldset className="form-stack meetup-fieldset" disabled={action.uncertain}>
        <Field label="Title" error={fieldError("title")} controlProps={{ name: "title", value: draft.title, maxLength: 120,
          required: true, disabled, onChange: (event) => change("title", event.target.value) }} />
        <Field as="textarea" label="Description" error={fieldError("description")} controlProps={{ name: "description",
          value: draft.description, maxLength: 3_000, disabled, onChange: (event) => change("description", event.target.value) }} />
        {canReschedule && <>
          <section className="form-stack meetup-form-group" aria-labelledby="meetup-when-heading">
            <h2 id="meetup-when-heading">When</h2>
            <div className="meetup-fields">
              <Field label="Date and time" error={fieldError("localStart")} controlProps={{ name: "localStart",
                type: "datetime-local", value: draft.localStart, required: true, disabled, onChange: (event) => change("localStart", event.target.value) }} />
              <Field label="Duration (minutes)" error={fieldError("durationMinutes")} controlProps={{ name: "durationMinutes", type: "number",
                min: 1, max: 1440, value: draft.durationMinutes, required: true, disabled, onChange: (event) => change("durationMinutes", event.target.value) }} />
            </div>
            <Field label="Planning zone" hint="Use a city-based zone such as America/Los_Angeles." error={fieldError("planningZone")}
              controlProps={{ name: "planningZone", value: draft.planningZone, maxLength: 100,
                required: true, disabled, onChange: (event) => change("planningZone", event.target.value) }} />
            {timeOptions.length > 1 && <Field as="select" label="Which time did you mean?"
              hint="The clocks change on this date, so this local time occurs twice." error={fieldError("utcOffsetMinutes")}
              controlProps={{ name: "utcOffsetMinutes", value: draft.utcOffsetMinutes ?? "", required: true, disabled,
                onChange: (event) => change("utcOffsetMinutes", event.target.value === "" ? null : Number(event.target.value)),
                children: <><option value="">Choose a time</option>{timeOptions.map((option, index) => (
                  <option value={option.utcOffsetMinutes} key={option.startAt}>{index === 0 ? "Earlier" : "Later"} ({offsetLabel(option.utcOffsetMinutes)})</option>
                ))}</>,
              }} />}
          </section>
          <section className="form-stack meetup-form-group" aria-labelledby="meetup-where-heading">
            <h2 id="meetup-where-heading">Where</h2>
            <Field as="select" label="Participation mode" error={fieldError("mode")} controlProps={{
              name: "mode", value: draft.mode, disabled,
              onChange: (event) => {
                const mode = meetupModeSchema.safeParse(event.target.value);
                if (mode.success) change("mode", mode.data);
              },
              children: meetupModeSchema.options.map((mode) => <option key={mode} value={mode}>{modeLabels[mode]}</option>),
            }} />
            {draft.mode !== "online" && <Field label="Location" error={fieldError("location")} controlProps={{ name: "location", value: draft.location,
              maxLength: 300, required: true, disabled, onChange: (event) => change("location", event.target.value) }} />}
            {draft.mode !== "in-person" && <Field label="Meeting URL" error={fieldError("meetingUrl")} controlProps={{ name: "meetingUrl", type: "url",
              value: draft.meetingUrl, maxLength: 2048, required: true, disabled, onChange: (event) => change("meetingUrl", event.target.value) }} />}
          </section>
        </>}
        {editing && canReschedule && <p className={scheduleEdit ? "notice" : "hint"} role="status">
          {scheduleEdit ? "Saving these schedule or joining changes will return the meetup to Proposed. Members will need to RSVP again."
            : "Changes to the schedule or joining details require fresh replies. Title and description corrections preserve replies."}
        </p>}
        {editing && !canReschedule && <p className="hint">This edit is limited to the title and description.</p>}
        </fieldset>
        {action.status.message && <p className="error" role="alert">{action.status.message}</p>}
        {action.uncertain && <p className="hint">The save may have gone through. Try the same save again to check.</p>}
        <div className="row">
          <Button type="submit" aria-busy={action.pending} disabled={action.pending || refreshing || !!refreshError || (!action.uncertain && (disabled || stale || action.conflict))}>
            {editing ? "Save changes" : "Propose meetup"}
          </Button>
          {saved && <Link to="/c/$slug/meetups/$meetupId" params={{ ...params, meetupId: saved }}>View meetup</Link>}
        </div>
      </form>
    </>
  );
}
