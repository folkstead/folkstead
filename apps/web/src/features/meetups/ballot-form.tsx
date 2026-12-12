import { Link, useRouter } from "@tanstack/react-router";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { z } from "zod";
import type { Community } from "../../../../../libs/contracts/src/community";
import { meetupModeSchema, meetupTimeOptions } from "../../../../../libs/contracts/src/meetup";
import type { CreateMeetup } from "../../../../../libs/contracts/src/meetup";
import { createMeetupBallotSchema, meetupBallotMaxOptions } from "../../../../../libs/contracts/src/meetup-ballot";
import { BackLink, Button, Field, PageHeader } from "../../../../../libs/ui/src/controls";
import { NoticeContext } from "../../state";
import { SuggestedTimes } from "../usual-times/suggested-times";
import { localZone, modeLabels } from "./meetup-time";
import { ballotPath, useMeetupWrite } from "./resource";
import { resolvedOffset, timeProblem, WhichTimeField } from "./time-choice";

type TimeDraft = { localStart: string; utcOffsetMinutes: number | null };
type Draft = {
  title: string;
  description: string;
  planningZone: string;
  durationMinutes: string;
  mode: CreateMeetup["mode"];
  times: TimeDraft[];
};

const timeLabels = ["First time", "Second time", "Third time"];
const joinHints = {
  "in-person": "The location is entered when a time is chosen.",
  online: "The meeting link is entered when a time is chosen.",
  hybrid: "The location and meeting link are entered when a time is chosen.",
};

function makeDraft(): Draft {
  return {
    title: "", description: "", planningZone: localZone(), durationMinutes: "60", mode: "in-person",
    times: [{ localStart: "", utcOffsetMinutes: null }, { localStart: "", utcOffsetMinutes: null }],
  };
}

export function BallotForm({ community }: { community: Community }) {
  const [initial] = useState(makeDraft);
  const [draft, setDraft] = useState(initial);
  const [saved, setSaved] = useState<string>();
  const action = useMeetupWrite();
  const router = useRouter();
  const notice = useContext(NoticeContext);
  const params = { slug: community.slug };
  const disabled = !!saved || action.pending;
  const unsaved = !saved && (action.pending || JSON.stringify(draft) !== JSON.stringify(initial));
  const zone = draft.planningZone.trim();
  const timeOptions = useMemo(() => draft.times.map(({ localStart }) => meetupTimeOptions(localStart, zone)), [draft.times, zone]);
  const form = useRef<HTMLFormElement>(null);
  const [focusName, setFocusName] = useState<string>();
  useEffect(() => {
    if (!focusName) return;
    form.current?.querySelector<HTMLElement>(`[name="${focusName}"]`)?.focus();
    setFocusName(undefined);
  }, [focusName]);
  const fieldError = (name: string) => action.status.fields[name]?.[0];

  function change<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((current) => ({
      ...current, [key]: value,
      ...(key === "planningZone" ? { times: current.times.map(({ localStart }) => ({ localStart, utcOffsetMinutes: null })) } : {}),
    }));
  }

  function changeTime(index: number, time: TimeDraft) {
    setDraft((current) => ({ ...current, times: current.times.map((existing, position) => position === index ? time : existing) }));
  }

  const timeFilled = draft.times.every(({ localStart }) => localStart !== "");
  const ordinals = ["first", "second", "third"];

  function addSuggested(localStart: string, label: string) {
    const empty = draft.times.findIndex((time) => time.localStart === "");
    const index = empty >= 0 ? empty : draft.times.length;
    if (index >= meetupBallotMaxOptions) return "";
    const time = { localStart, utcOffsetMinutes: null };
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
    const starts: number[] = [];
    const options = draft.times.map((time, index) => {
      const choices = timeOptions[index] ?? [];
      const offset = resolvedOffset(choices, time.utcOffsetMinutes);
      const problem = timeProblem({ localStart: time.localStart, planningZone: zone, options: choices, offset });
      if (problem) timeFields[problem.field === "planningZone" ? "planningZone" : problem.field + (index + 1)] = [problem.message];
      const start = Date.parse(choices.find((choice) => choice.utcOffsetMinutes === offset)?.startAt ?? "");
      if (!problem && start <= Date.now()) timeFields["localStart" + (index + 1)] = ["Choose a future time."];
      if (!problem) starts.push(start);
      return { localStart: time.localStart, utcOffsetMinutes: offset ?? 0 };
    });
    if (new Set(starts).size !== starts.length) timeFields.options = ["Choose a different time for each option."];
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
      <BackLink><Link to="/c/$slug/meetups" params={params} search={{ view: "upcoming" }}>Back to Meetups</Link></BackLink>
      <PageHeader eyebrow={community.name} title="Find a Time">
        Offer two or three times. Members choose every time that works for them.
      </PageHeader>
      <form ref={form} className="panel form-stack meetup-form" onSubmit={submit} aria-busy={action.pending} data-release-editing={unsaved || undefined} noValidate>
        <fieldset className="form-stack meetup-fieldset" disabled={action.uncertain}>
          <Field label="Title" error={fieldError("title")} controlProps={{ name: "title", value: draft.title, maxLength: 120,
            required: true, disabled, onChange: (event) => change("title", event.target.value) }} />
          <Field as="textarea" label="Description" error={fieldError("description")} controlProps={{ name: "description",
            value: draft.description, maxLength: 3_000, disabled, onChange: (event) => change("description", event.target.value) }} />
          <section className="form-stack meetup-form-group" aria-labelledby="ballot-when-heading" data-testid="ballot-times">
            <h2 id="ballot-when-heading">When</h2>
            <div className="meetup-fields">
              <Field label="Duration (minutes)" error={fieldError("durationMinutes")} controlProps={{ name: "durationMinutes", type: "number",
                min: 1, max: 1440, value: draft.durationMinutes, required: true, disabled, onChange: (event) => change("durationMinutes", event.target.value) }} />
              <Field label="Planning zone" hint="Use a city-based zone such as America/Los_Angeles." error={fieldError("planningZone")}
                controlProps={{ name: "planningZone", value: draft.planningZone, maxLength: 100,
                  required: true, disabled, onChange: (event) => change("planningZone", event.target.value) }} />
            </div>
            <SuggestedTimes communityId={community.id} planningZone={zone} disabled={disabled} actionLabel="Add"
              usedStarts={draft.times.map(({ localStart }) => localStart)}
              full={timeFilled && draft.times.length >= meetupBallotMaxOptions}
              fullHint="All three times are filled. Clear one to add a suggestion." onUse={addSuggested} />
            {draft.times.map((time, index) => {
              const label = timeLabels[index] ?? "";
              const position = index + 1;
              return (
                <div className="form-stack" key={index}>
                  <Field label={label} error={fieldError("localStart" + position)} controlProps={{ name: "localStart" + position,
                    type: "datetime-local", value: time.localStart, required: true, disabled,
                    onChange: (event) => changeTime(index, { localStart: event.target.value, utcOffsetMinutes: null }) }} />
                  <WhichTimeField options={timeOptions[index] ?? []} value={time.utcOffsetMinutes} error={fieldError("utcOffsetMinutes" + position)}
                    disabled={disabled} name={"utcOffsetMinutes" + position} label={`Which time did you mean? (${label.toLowerCase()})`}
                    onChange={(utcOffsetMinutes) => changeTime(index, { localStart: time.localStart, utcOffsetMinutes })} />
                  {index === meetupBallotMaxOptions - 1 && <div><Button type="button" variant="quiet" disabled={disabled}
                    onClick={() => {
                      setDraft((current) => ({ ...current, times: current.times.slice(0, meetupBallotMaxOptions - 1) }));
                      setFocusName("addTime");
                    }}>Remove third time</Button></div>}
                </div>
              );
            })}
            {draft.times.length < meetupBallotMaxOptions && <div><Button type="button" name="addTime" variant="secondary" disabled={disabled}
              onClick={() => {
                setDraft((current) => ({ ...current, times: [...current.times, { localStart: "", utcOffsetMinutes: null }] }));
                setFocusName("localStart3");
              }}>Add a third time</Button></div>}
            {fieldError("options") && <p className="error" role="alert">{fieldError("options")}</p>}
            <p className="hint">The organizer sees how many members can make each time, not who chose it. In a small group, totals can sometimes reveal individual choices.</p>
          </section>
          <section className="form-stack meetup-form-group" aria-labelledby="ballot-participation-heading">
            <h2 id="ballot-participation-heading">Participation</h2>
            <Field as="select" label="Participation mode" hint={joinHints[draft.mode]} error={fieldError("mode")} controlProps={{
              name: "mode", value: draft.mode, disabled,
              onChange: (event) => {
                const mode = meetupModeSchema.safeParse(event.target.value);
                if (mode.success) change("mode", mode.data);
              },
              children: meetupModeSchema.options.map((mode) => <option key={mode} value={mode}>{modeLabels[mode]}</option>),
            }} />
          </section>
        </fieldset>
        {action.status.message && <p className="error" role="alert">{action.status.message}</p>}
        {action.uncertain && <p className="hint">The save may have gone through. Try the same save again to check.</p>}
        <div className="row">
          <Button type="submit" aria-busy={action.pending} disabled={action.pending || !!saved}>Share times</Button>
          {saved && <Link to="/c/$slug/meetups/ballots/$ballotId" params={{ ...params, ballotId: saved }}>View times</Link>}
        </div>
      </form>
    </>
  );
}
