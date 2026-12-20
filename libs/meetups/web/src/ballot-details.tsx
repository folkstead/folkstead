import { Link, useRouter } from "@tanstack/react-router";
import { useContext, useId, useState } from "react";
import type { FormEvent } from "react";
import { z } from "zod";
import type { Community } from "@folkstead/contracts/community";
import { meetupJoinDetailsSchema } from "@folkstead/contracts/meetup";
import {
  convertMeetupBallotSchema, meetupBallotDetailSchema, meetupBallotTransitionSchema, meetupBallotVoteSchema,
} from "#meetups/contracts";
import type { MeetupBallotDetail, MeetupBallotState } from "#meetups/contracts";
import { Button, Chip, Field, InlineError, Notice, PageHeader, SectionHeading } from "@folkstead/ui/controls";
import { Tray } from "@folkstead/ui/tray";
import { meetupAncestors } from "./meetup-ancestors";
import { localZone, NoticeContext, PageUnavailable } from "#platform/web";
import { modeLabels, timeRange } from "./meetup-time";
import { ballotPath, useMeetupResource, useMeetupWrite } from "./resource";

type Ballot = MeetupBallotDetail;
type Option = Ballot["options"][number];
type Refresh = { refreshing: boolean; refresh: () => Promise<void>; refreshError: string; denyAccess: () => Promise<void> };

const stateLabels: Record<MeetupBallotState, string> = { open: "Open", converted: "Time chosen", cancelled: "Cancelled", expired: "Closed" };
const stateTones = { open: "accent", converted: "success", cancelled: "danger", expired: undefined } as const;
const closedText = {
  converted: "A time was chosen and the meetup was proposed. Reply to the meetup to say whether you can make it.",
  cancelled: "This ballot was cancelled, so no one can choose times on it.",
  expired: "Every time on this ballot has passed, so it is closed.",
};

function totalText(total: number) {
  return total === 0 ? "No one yet" : total === 1 ? "1 member can make this" : `${total} members can make this`;
}

function shortTime(startAt: string) {
  return new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(startAt));
}

/** One writer for the ballot's actions. A stale answer refreshes the ballot and keeps the member's input for another try. */
function useBallotWrite({ denyAccess, refresh }: Pick<Refresh, "denyAccess" | "refresh">, retryMessage: string) {
  const action = useMeetupWrite(denyAccess, async () => {
    await refresh();
    action.acknowledge();
    action.setStatus({ message: retryMessage, fields: {} });
  });
  return action;
}

/** A time in the viewer's zone, for use inside a label or a row. */
function OptionTime({ ballot, option, id }: { ballot: Ballot; option: Option; id: string }) {
  const range = { startAt: option.startAt, durationMinutes: ballot.durationMinutes };
  return <time className="meetup-time" id={id + "-time"} dateTime={option.startAt}>{timeRange(range, localZone())}</time>;
}

function VoteForm({ ballot, path, refreshing, refresh, refreshError, denyAccess }: { ballot: Ballot; path: string } & Refresh) {
  const [draft, setDraft] = useState<string[]>();
  const action = useBallotWrite({ denyAccess, refresh }, "Your times changed elsewhere. Review them, then save again.");
  const notice = useContext(NoticeContext);
  const id = useId();
  const saved = ballot.ownResponse.optionIds;
  const selected = draft ?? saved;
  // A saved choice that passed stays checked for context and is excluded from the next write.
  const votableSelection = ballot.options.filter((option) => option.votable && selected.includes(option.id)).map((option) => option.id);
  const disabled = !ballot.canVote || action.pending || action.uncertain;
  const blocked = disabled || refreshing || !!refreshError || action.conflict;

  function save(clear = false) {
    if (blocked) return;
    const optionIds = clear ? [] : votableSelection;
    const body = meetupBallotVoteSchema.parse({ optionIds, expectedVersion: ballot.ownResponse.version });
    void action.write(path + "/response", "PUT", body, async () => {
      notice(clear ? "Times cleared." : "Times saved.");
      await refresh();
      setDraft(undefined);
    }, refresh);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    save();
  }

  return (
    <form className="form-stack" onSubmit={submit} aria-busy={action.pending} data-release-editing={!!draft || action.pending || undefined} noValidate>
      <fieldset className="meetup-fieldset" disabled={disabled}>
        <legend>Which times work for you?</legend>
        <ul className="ballot-options">
          {ballot.options.map((option) => (
            <li key={option.id} data-testid="ballot-option">
              <label className="check check-row">
                <input type="checkbox" name="optionIds" value={option.id} checked={selected.includes(option.id)} disabled={!option.votable}
                  aria-labelledby={`${id}-${option.id}-time`}
                  onChange={(event) => setDraft(event.target.checked ? [...selected, option.id] : selected.filter((chosen) => chosen !== option.id))} />
                <span className="stack-tight">
                  <OptionTime ballot={ballot} option={option} id={`${id}-${option.id}`} />
                  {!option.votable && <span className="meta">This time has passed</span>}
                </span>
              </label>
            </li>
          ))}
        </ul>
      </fieldset>
      <div className="stack-tight">
        <p role="status">{saved.length ? `You chose ${saved.length === 1 ? "1 time" : `${saved.length} times`}.` : "You have not chosen any times yet."}</p>
        <p>The organizer sees how many members can make each time, not who chose it.</p>
      </div>
      <Tray label="Save your times" className="meetup-tray">
        <InlineError>{refreshError}</InlineError>
        <InlineError>{action.status.message}</InlineError>
        {action.uncertain && <p className="hint">Your times may have been saved. Retry the same request to check.</p>}
        <div className="meetup-tray-row">
          <p className="meetup-tray-summary">{votableSelection.length === 1 ? "1 time selected" : `${votableSelection.length} times selected`}</p>
          {action.uncertain
            ? <Button type="button" variant="secondary" pending={action.pending} disabled={action.pending || refreshing || !!refreshError}
              onClick={() => void action.retry()}>Retry saving times</Button>
            : <Button type="submit" pending={action.pending} disabled={blocked || !draft}>Save my times</Button>}
          {saved.length > 0 && <Button type="button" variant="secondary" disabled={blocked} onClick={() => save(true)}>Clear my times</Button>}
        </div>
      </Tray>
    </form>
  );
}

function ChooseTime({ ballot, slug, path, option, onClose, refreshing, refresh, refreshError, denyAccess }: {
  ballot: Ballot; slug: string; path: string; option: Option; onClose: () => void;
} & Refresh) {
  const [draft, setDraft] = useState({ location: "", meetingUrl: "" });
  const action = useBallotWrite({ denyAccess, refresh }, "This ballot changed. Review the latest details, then try again.");
  const notice = useContext(NoticeContext);
  const router = useRouter();
  const blocked = action.pending || refreshing || !!refreshError || action.conflict;
  const fieldError = (name: string) => action.status.fields[name]?.[0];

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (action.uncertain) {
      void action.retry();
      return;
    }
    if (blocked) return;
    const join = meetupJoinDetailsSchema.safeParse({
      mode: ballot.mode, location: ballot.mode === "online" ? "" : draft.location, meetingUrl: ballot.mode === "in-person" ? "" : draft.meetingUrl,
    });
    if (!join.success) {
      action.setStatus({ message: "Check the highlighted fields.", fields: z.flattenError(join.error).fieldErrors });
      return;
    }
    const body = convertMeetupBallotSchema.parse({ optionId: option.id, location: join.data.location, meetingUrl: join.data.meetingUrl, expectedVersion: ballot.version });
    void action.write(path + "/convert", "POST", body, async (_id, meetupId) => {
      if (!meetupId) {
        await refresh();
        return;
      }
      notice("Meetup proposed.");
      await router.navigate({ to: "/c/$slug/meetups/$meetupId", params: { slug, meetupId }, replace: true });
    }, refresh);
  }

  return (
    <Notice label="Chosen time" data-testid="ballot-convert" aria-busy={action.pending}>
      <form className="form-stack" onSubmit={submit} noValidate>
        <h3>Propose {shortTime(option.startAt)}</h3>
        <p>Members will be asked to RSVP again, including anyone who chose this time. Choosing it closes this ballot.</p>
        <fieldset className="form-stack meetup-fieldset" disabled={action.uncertain}>
          {ballot.mode !== "online" && <Field label="Location" error={fieldError("location")} controlProps={{ name: "location", value: draft.location,
            maxLength: 300, required: true, disabled: action.pending, onChange: (event) => setDraft({ ...draft, location: event.target.value }) }} />}
          {ballot.mode !== "in-person" && <Field label="Meeting URL" error={fieldError("meetingUrl")} controlProps={{ name: "meetingUrl", type: "url",
            value: draft.meetingUrl, maxLength: 2048, required: true, disabled: action.pending, onChange: (event) => setDraft({ ...draft, meetingUrl: event.target.value }) }} />}
        </fieldset>
        <InlineError>{action.status.message}</InlineError>
        {action.uncertain && <p className="hint">The change may have gone through. Try the same request again to check.</p>}
        <div className="row">
          <Button type="submit" pending={action.pending} disabled={blocked && !action.uncertain}>Propose meetup</Button>
          <Button type="button" variant="secondary" disabled={action.pending} onClick={onClose}>Cancel</Button>
        </div>
      </form>
    </Notice>
  );
}

function Times({ ballot, slug, path, ...refresh }: { ballot: Ballot; slug: string; path: string } & Refresh) {
  const [choosing, setChoosing] = useState<string>();
  const id = useId();
  const option = ballot.options.find((candidate) => candidate.id === choosing);
  const ownIds = ballot.ownResponse.optionIds;
  const showTotals = ballot.options.some(({ total }) => total !== null);
  return (
    <div className="stack">
      <ul className="ballot-options">
        {ballot.options.map((candidate) => (
          <li key={candidate.id} data-testid="ballot-option">
            <OptionTime ballot={ballot} option={candidate} id={`${id}-${candidate.id}`} />
            {candidate.total !== null && <p><Chip tone={candidate.total > 0 ? "accent" : undefined}>{totalText(candidate.total)}</Chip></p>}
            {!ballot.canVote && ownIds.includes(candidate.id) && <p>You chose this time</p>}
            {ballot.canConvert && candidate.votable && <div><Button type="button" variant="secondary" aria-expanded={choosing === candidate.id}
              aria-label={"Choose this time, " + shortTime(candidate.startAt)} onClick={() => setChoosing(candidate.id)}>Choose this time</Button></div>}
          </li>
        ))}
      </ul>
      {showTotals && <p>You see how many members can make each time, not who chose it. In a small group, totals can sometimes reveal individual choices.</p>}
      {ballot.canConvert && option?.votable && <ChooseTime key={option.id} ballot={ballot} slug={slug} path={path} option={option} onClose={() => setChoosing(undefined)} {...refresh} />}
    </div>
  );
}

export function BallotDetails({ community, initial }: { community: Community; initial: Ballot }) {
  const path = ballotPath(community.id, initial.id);
  const resource = useMeetupResource(initial, path, meetupBallotDetailSchema);
  const { data: ballot, unavailable, refresh, refreshing, refreshError, denyAccess } = resource;
  const [cancelling, setCancelling] = useState(false);
  const action = useBallotWrite({ denyAccess, refresh }, "This ballot changed. Review the latest details, then try again.");
  const notice = useContext(NoticeContext);
  const params = { slug: community.slug };
  const writeBlocked = action.pending || refreshing || !!refreshError || action.conflict || action.uncertain;

  function cancel() {
    if (writeBlocked) return;
    void action.write(path + "/cancel", "POST", meetupBallotTransitionSchema.parse({ expectedVersion: ballot.version }), async () => {
      setCancelling(false);
      notice("Ballot cancelled.");
      await refresh();
    }, async () => {
      setCancelling(false);
      await refresh();
    });
  }

  if (unavailable) return <PageUnavailable />;
  return (
    <>
      <PageHeader eyebrow={community.name} title={ballot.title} ancestors={meetupAncestors(community.slug)}
        status={<div className="row"><Chip tone={stateTones[ballot.state]}>{stateLabels[ballot.state]}</Chip><Chip>{modeLabels[ballot.mode]}</Chip></div>}
        actions={[{ label: "Refresh", icon: "refresh", variant: "quiet", pending: refreshing, onSelect: () => void refresh() }]} />
      {!ballot.canVote && <InlineError className="meetup-page-error">{refreshError}</InlineError>}
      <div className="layout">
        <div className="stack meetup-side-detail">
          <section className="panel stack-tight meetup-info" aria-label="Ballot details">
            <p className="meetup-time">{ballot.durationMinutes} minutes</p>
            <p className="meta">{ballot.organizerDisplayName ? "Organized by " + ballot.organizerDisplayName : "Organizer unavailable"}</p>
          </section>
          {ballot.description && <p className="reading-text">{ballot.description}</p>}
          {ballot.state !== "open" && <div className="stack-tight">
            <p>{closedText[ballot.state]}</p>
            {ballot.state === "converted" && ballot.meetupId
              ? <div><Button asChild variant="secondary"><Link to="/c/$slug/meetups/$meetupId" params={{ ...params, meetupId: ballot.meetupId }}>View meetup</Link></Button></div>
              : ballot.state !== "converted" && <div><Button asChild variant="secondary"><Link to="/c/$slug/meetups/find-a-time" params={params}>Find a time</Link></Button></div>}
          </div>}
          {(ballot.canCancel || cancelling || action.status.message) && <div className="stack meetup-section" aria-busy={action.pending}>
            {ballot.canCancel && <div><Button type="button" variant="danger" disabled={writeBlocked || cancelling}
              onClick={() => setCancelling(true)}>Cancel ballot</Button></div>}
            {cancelling && <Notice tone="danger">
              <p>Cancel this ballot? Members will no longer be able to choose times, and the ballot stays visible to anyone with its link.</p>
              <div className="row">
                <Button type="button" variant="danger" disabled={writeBlocked || !ballot.canCancel} onClick={cancel}>Yes, cancel ballot</Button>
                <Button type="button" variant="secondary" disabled={action.pending} onClick={() => setCancelling(false)}>Keep ballot</Button>
              </div>
            </Notice>}
            <InlineError>{action.status.message}</InlineError>
            {action.uncertain && <div className="stack-tight">
              <p className="hint">The change may have gone through. Retry this action to check.</p>
              <div><Button type="button" variant="secondary" disabled={action.pending || refreshing || !!refreshError}
                onClick={() => void action.retry()}>Retry cancellation</Button></div>
            </div>}
          </div>}
        </div>
        <section className="stack meetup-info" aria-label="Times" data-testid="ballot-times">
          <SectionHeading><h2>Times</h2></SectionHeading>
          {ballot.canVote
            ? <VoteForm ballot={ballot} path={path} refreshing={refreshing} refresh={refresh} refreshError={refreshError} denyAccess={denyAccess} />
            : <Times ballot={ballot} slug={community.slug} path={path} refreshing={refreshing} refresh={refresh} refreshError={refreshError} denyAccess={denyAccess} />}
        </section>
      </div>
    </>
  );
}
