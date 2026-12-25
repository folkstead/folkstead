import { Link, useRouter } from "@tanstack/react-router";
import { useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { z } from "zod";
import type { Community } from "@folkstead/contracts/community";
import { meetupModeSchema, meetupTimeOptions } from "@folkstead/contracts/meetup";
import type { CreateMeetup } from "@folkstead/contracts/meetup";
import { createMeetupBallotSchema, meetupBallotMaxOptions } from "#meetups/contracts";
import { Button, Field, InlineError, PageHeader, SectionHeading, Segmented } from "@folkstead/ui/controls";
import { Tray } from "@folkstead/ui/tray";
import { meetupAncestors } from "./meetup-ancestors";
import { knowsTimeZone, NoticeContext, sameTimeZone, TimeZoneSheet, timeZoneCity, usableTimeZone } from "#platform/web";
import { SuggestedTimes } from "#usual-times/web";
import { modeLabels } from "./meetup-time";
import { ballotPath, useMeetupWrite } from "./resource";
import { resolvedOffset, spelledZone, timeProblem, validZone, WhichTimeField } from "./time-choice";
import { DurationField, joinStart, SheetRow, splitStart } from "./form-parts";

type TimeDraft = ReturnType<typeof splitStart> & { utcOffsetMinutes: number | null };
type Draft = {
  title: string;
  description: string;
  planningZone: string;
  durationMinutes: string;
  mode: CreateMeetup["mode"];
  times: TimeDraft[];
};

const timeLabels = ["First time", "Second time", "Third time"];
const emptyTime: TimeDraft = { date: "", time: "", utcOffsetMinutes: null };
const modeChoices = meetupModeSchema.options.map((value) => ({ value, label: value === "hybrid" ? "Both" : modeLabels[value] }));
const joinHints = {
  "in-person": "The location is entered when a time is chosen.",
  online: "The meeting link is entered when a time is chosen.",
  hybrid: "The location and meeting link are entered when a time is chosen.",
};

function makeDraft(communityZone: string): Draft {
  return {
    title: "", description: "", planningZone: communityZone, durationMinutes: "60", mode: "in-person",
    times: [emptyTime, emptyTime],
  };
}

export function BallotForm({ community }: { community: Community }) {
  const [initial] = useState(() => makeDraft(spelledZone(community.timeZone)));
  const [draft, setDraft] = useState(initial);
  const [saved, setSaved] = useState<string>();
  const action = useMeetupWrite();
  const router = useRouter();
  const notice = useContext(NoticeContext);
  const params = { slug: community.slug };
  const disabled = !!saved || action.pending;
  const unsaved = !saved && (action.pending || JSON.stringify(draft) !== JSON.stringify(initial));
  const zone = draft.planningZone;
  const zoneProblem = validZone(zone) ? undefined
    : `This browser can’t work out times in ${timeZoneCity(zone)}. Choose another time zone, then enter the times.`;
  const timeOptions = useMemo(() => draft.times.map((time) => meetupTimeOptions(joinStart(time), zone)), [draft.times, zone]);
  const form = useRef<HTMLFormElement>(null);
  const zoneRow = useRef<HTMLButtonElement>(null);
  const zoneSheetId = useId();
  const [zoneOpen, setZoneOpen] = useState(false);
  const [focusName, setFocusName] = useState<string>();
  useEffect(() => {
    if (!focusName) return;
    form.current?.querySelector<HTMLElement>(`[name="${focusName}"]`)?.focus();
    setFocusName(undefined);
  }, [focusName]);
  useEffect(() => {
    if (!action.pending && Object.keys(action.status.fields).length) {
      form.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid]')?.focus();
    }
  }, [action.pending, action.status.fields]);
  const fieldError = (name: string) => action.status.fields[name]?.[0];

  function change<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((current) => ({
      ...current, [key]: value,
      ...(key === "planningZone" ? { times: current.times.map((time) => ({ ...time, utcOffsetMinutes: null })) } : {}),
    }));
  }

  function changeTime(index: number, time: TimeDraft) {
    setDraft((current) => ({ ...current, times: current.times.map((existing, position) => position === index ? time : existing) }));
  }

  const allSlotsUsed = draft.times.every(({ date, time }) => date || time);
  const ordinals = ["first", "second", "third"];

  function addSuggested(localStart: string, label: string) {
    const empty = draft.times.findIndex(({ date, time }) => !date && !time);
    const index = empty >= 0 ? empty : draft.times.length;
    if (index >= meetupBallotMaxOptions) return "";
    const time = { ...splitStart(localStart), utcOffsetMinutes: null };
    setDraft((current) => ({ ...current, times: index < current.times.length
      ? current.times.map((existing, position) => position === index ? time : existing) : [...current.times, time] }));
    return label + " added as the " + (ordinals[index] ?? "next") + " time.";
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (action.pending || saved) return;
    if (action.uncertain) {
      void action.retry();
      return;
    }
    // Check every time and every other field together, so one submit reports every problem.
    const timeFields: Record<string, string[]> = {};
    const starts = new Set<number>();
    const options = draft.times.map((time, index) => {
      const position = index + 1;
      const localStart = joinStart(time);
      const choices = timeOptions[index] ?? [];
      const offset = resolvedOffset(choices, time.utcOffsetMinutes);
      const problem = timeProblem({ localStart, planningZone: zone, options: choices, offset });
      const start = Date.parse(choices.find((choice) => choice.utcOffsetMinutes === offset)?.startAt ?? "");
      if (problem?.field === "localStart" && !time.date) {
        timeFields["date" + position] = [time.time ? "Enter a date." : problem.message];
      } else if (problem) {
        // The zone row already explains a zone this browser does not know, so that key is not shown and only blocks the save.
        const field = problem.field === "planningZone" ? "unshownZone" : problem.field + position;
        timeFields[field] = [problem.field === "localStart" && !time.time ? "Enter a start time." : problem.message];
      } else if (start <= Date.now()) {
        timeFields["localStart" + position] = ["Choose a future time."];
      } else if (starts.has(start)) {
        timeFields["localStart" + position] = ["Choose a different time for each option."];
      } else {
        starts.add(start);
      }
      return { localStart, utcOffsetMinutes: offset ?? 0 };
    });
    const result = createMeetupBallotSchema.safeParse({
      title: draft.title, description: draft.description, planningZone: zone, durationMinutes: Number(draft.durationMinutes),
      mode: draft.mode, options,
    });
    if (!result.success || Object.keys(timeFields).length) {
      // The time rows above report their own problems, so the schema's combined option messages would only repeat them.
      const schemaFields: Record<string, string[]> = result.success ? {} : { ...z.flattenError(result.error).fieldErrors };
      delete schemaFields.options;
      action.setStatus({ message: "Check the highlighted fields.", fields: { ...schemaFields, ...timeFields } });
      return;
    }
    void action.write(ballotPath(community.id), "POST", result.data, async (id) => {
      setSaved(id);
      notice("Times shared.");
      await router.navigate({ to: "/c/$slug/meetups/ballots/$ballotId", params: { ...params, ballotId: id }, replace: true });
    });
  }

  return (
    <>
      <PageHeader plain eyebrow={community.name} title="Find a Time" ancestors={meetupAncestors(community.slug)}>
        Offer two or three times. Members choose every time that works for them.
      </PageHeader>
      <form ref={form} className="form-stack meetup-form" onSubmit={submit} aria-busy={action.pending} data-release-editing={unsaved || undefined} noValidate>
        <fieldset className="form-stack meetup-fieldset" disabled={action.uncertain}>
          <Field label="Title" error={fieldError("title")} controlProps={{ name: "title", value: draft.title, maxLength: 120,
            required: true, disabled, onChange: (event) => change("title", event.target.value) }} />
          <Field as="textarea" label="Description" error={fieldError("description")} controlProps={{ name: "description",
            value: draft.description, maxLength: 3_000, disabled, onChange: (event) => change("description", event.target.value) }} />
          <section className="form-stack meetup-form-group" aria-labelledby="ballot-when-heading" data-testid="ballot-times">
            <SectionHeading><h2 id="ballot-when-heading">When</h2></SectionHeading>
            <SuggestedTimes communityId={community.id} planningZone={zone} disabled={disabled} actionLabel="Add"
              usedStarts={draft.times.map(joinStart)}
              full={allSlotsUsed && draft.times.length >= meetupBallotMaxOptions}
              fullHint="All three times are filled. Clear one to add a suggestion." onUse={addSuggested} />
            {draft.times.map((time, index) => {
              const label = timeLabels[index] ?? "";
              const position = index + 1;
              const dateError = fieldError("date" + position) ?? (index === 0 ? fieldError("options") : undefined);
              return (
                <fieldset className="meetup-fieldset form-stack" key={index}>
                  <legend>{label}</legend>
                  <div className="meetup-start">
                    <Field label="Date" error={dateError} controlProps={{ name: "date" + position, type: "date", value: time.date, required: true, disabled,
                      onChange: (event) => changeTime(index, { ...time, date: event.target.value, utcOffsetMinutes: null }) }} />
                    <Field label="Starts" error={fieldError("localStart" + position)} controlProps={{ name: "time" + position,
                      type: "time", value: time.time, required: true, disabled,
                      onChange: (event) => changeTime(index, { ...time, time: event.target.value, utcOffsetMinutes: null }) }} />
                  </div>
                  <WhichTimeField options={timeOptions[index] ?? []} value={time.utcOffsetMinutes} error={fieldError("utcOffsetMinutes" + position)}
                    disabled={disabled} name={"utcOffsetMinutes" + position} label={`Which time did you mean? (${label.toLowerCase()})`}
                    onChange={(utcOffsetMinutes) => changeTime(index, { ...time, utcOffsetMinutes })} />
                  {index === meetupBallotMaxOptions - 1 && <div><Button type="button" variant="quiet" disabled={disabled}
                    onClick={() => {
                      setDraft((current) => ({ ...current, times: current.times.slice(0, meetupBallotMaxOptions - 1) }));
                      setFocusName("addTime");
                    }}>Remove third time</Button></div>}
                </fieldset>
              );
            })}
            {draft.times.length < meetupBallotMaxOptions && <div><Button type="button" name="addTime" variant="secondary" disabled={disabled}
              onClick={() => {
                setDraft((current) => ({ ...current, times: [...current.times, emptyTime] }));
                setFocusName("date3");
              }}>Add a third time</Button></div>}
            <DurationField value={draft.durationMinutes} error={fieldError("durationMinutes")} disabled={disabled}
              onChange={(value) => change("durationMinutes", value)} />
            <div className="panel meetup-rows">
              <SheetRow label="Time zone" value={timeZoneCity(usableTimeZone(zone))} sheetId={zoneSheetId} open={zoneOpen}
                error={zoneProblem ?? fieldError("planningZone")} disabled={disabled} controlRef={zoneRow} onOpen={() => setZoneOpen(true)} />
            </div>
            <p>The organizer sees how many members can make each time, not who chose it. In a small group, totals can sometimes reveal individual choices.</p>
          </section>
          <section className="form-stack meetup-form-group" aria-labelledby="ballot-where-heading">
            <SectionHeading><h2 id="ballot-where-heading">Where</h2></SectionHeading>
            <div className="stack-tight meetup-mode">
              <Segmented label="How people take part" value={draft.mode} options={modeChoices} disabled={disabled}
                onChange={(mode) => change("mode", mode)} />
              <p className="hint">{joinHints[draft.mode]}</p>
              <InlineError>{fieldError("mode")}</InlineError>
            </div>
          </section>
        </fieldset>
        <Tray label="Share this ballot" className="meetup-tray">
          <InlineError>{action.status.message}</InlineError>
          {action.uncertain && <p className="hint">The save may have gone through. Try the same save again to check.</p>}
          <div className="meetup-tray-row">
            <p className="meetup-tray-summary">{draft.times.filter((time) => joinStart(time)).length} of {draft.times.length} times entered</p>
            <Button type="submit" pending={action.pending} disabled={!!saved}>Share times</Button>
            {saved && <Link to="/c/$slug/meetups/ballots/$ballotId" params={{ ...params, ballotId: saved }}>View times</Link>}
          </div>
        </Tray>
      </form>
      {zoneOpen && <TimeZoneSheet value={zone} communityZone={community.timeZone} savedZone={initial.planningZone} id={zoneSheetId} opener={zoneRow}
        onClose={() => setZoneOpen(false)} onChoose={(value) => {
          if (!sameTimeZone(value, zone) || !knowsTimeZone(zone)) change("planningZone", value);
          setZoneOpen(false);
        }} />}
    </>
  );
}
