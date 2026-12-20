import { Link, useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { Community } from "@folkstead/contracts/community";
import { hasFeature } from "@folkstead/contracts/features";
import { quickInviteSchema, quickInvitesSchema, quickInviteTimeAllowed } from "@folkstead/contracts/quick-invite";
import type { QuickInvite, QuickInvites } from "@folkstead/contracts/quick-invite";
import { Avatar, Button, Chip, EmptyState, Field, InlineError, PageHeader, SectionHeading, Segmented } from "@folkstead/ui/controls";
import { Icon } from "@folkstead/ui/icons";
import { Tray } from "@folkstead/ui/tray";
import { api, formatNearStart, NearTime, PageUnavailable, UnsavedContext, UpdateNotice, useLivePage, useRefreshedResource, useUnsaved } from "#platform/web";
import "./meetups.css";
import { joinStart, splitStart } from "./form-parts";
import { meetupAncestors } from "./meetup-ancestors";
import { formatMeetupStart } from "./meetup-time";
import { QuickInviteInterest, useQuickInviteWrite } from "./quick-invite-interest";
import type { InviteMessageAction } from "./quick-invite-interest";
import { quickInviteLocation, quickInvitePath, useInviteTime } from "./quick-invite-resource";

export const loadQuickInvites = (communityId: string, signal: AbortSignal) => api(quickInvitePath(communityId), quickInvitesSchema, { signal });
export const loadQuickInvite = (communityId: string, id: string, signal: AbortSignal) => api(quickInvitePath(communityId, id), quickInviteSchema, { signal });

function ancestors(slug: string) {
  return [...meetupAncestors(slug), { label: "Quick Invites", link: <Link to="/c/$slug/meetups/quick-invites" params={{ slug }} /> }];
}

function InviteStatus({ status }: { status: "ended" | "cancelled" }) {
  return <Chip tone={status === "cancelled" ? "danger" : undefined}>{status === "ended" ? "Ended" : "Cancelled"}</Chip>;
}

export function QuickInviteList({ community, initial, view, messageAction }: {
  community: Community;
  initial: QuickInvites;
  view: "active" | "history";
  messageAction?: InviteMessageAction;
}) {
  const params = { slug: community.slug };
  const resource = useRefreshedResource(initial, quickInvitePath(community.id), quickInvitesSchema, {
    failureMessage: "We couldn’t refresh quick invites. Try again.",
  });
  const { report } = useLivePage("quick-invites", resource);
  const [problem, setProblem] = useState<{ inviteId: string; message: string }>();
  const views = useRef<HTMLElement>(null);
  const invites = resource.data;
  const now = useInviteTime(invites.active);
  const active = invites.active.filter(({ startAt }) => Date.parse(startAt) > now);
  const history = [
    ...invites.active.filter(({ startAt }) => Date.parse(startAt) <= now).reverse().map((item) => ({ ...item, status: "ended" as const })),
    ...invites.history,
  ];
  if (resource.unavailable) return <PageUnavailable />;
  return <UnsavedContext.Provider value={report}>
    <PageHeader title="Quick Invites" eyebrow={community.name} ancestors={meetupAncestors(community.slug)}>
      Find company for something starting in the next 24 hours.
    </PageHeader>
    <div className="stack">
      <div className="row"><nav className="segmented" aria-label="Quick invite views" tabIndex={-1} ref={views}>
        <Link to="/c/$slug/meetups/quick-invites" params={params} search={{}} aria-current={view === "active" ? "page" : undefined}>Active</Link>
        <Link to="/c/$slug/meetups/quick-invites" params={params} search={{ view: "history" }} aria-current={view === "history" ? "page" : undefined}>History</Link>
      </nav></div>
      <InlineError>{resource.refreshError}</InlineError>
      {/* What a card said about an invite that has since left the list. */}
      {problem && !active.some(({ id }) => id === problem.inviteId) && <InlineError>{problem.message}</InlineError>}
      {view === "active" ? active.length ? <ul className="panel meetup-side-list" aria-label="Active invites">{active.map((invite) => (
        <li key={invite.id}><InviteCard community={community} invite={invite} refresh={resource.refresh}
          onSaved={(saved) => {
            setProblem(undefined);
            resource.replace((shown) => ({ ...shown, active: shown.active.map((item) => item.id === saved.id ? saved : item) }));
          }}
          onProblem={(message) => setProblem({ inviteId: invite.id, message })} {...(messageAction && { messageAction })} /></li>
      ))}</ul> : <EmptyState title="No active invites">Invite someone to join you in the next 24 hours.</EmptyState>
        : history.length ? <section className="panel stack-tight"><SectionHeading><h2>History</h2></SectionHeading>
          <ul className="item-rows">{history.map((invite) => <li key={invite.id} className="row spread">
            <div className="stack-tight">
              <Link className="item-title reading-text" to="/c/$slug/meetups/quick-invites/$inviteId" params={{ ...params, inviteId: invite.id }}>{invite.title}</Link>
              <p className="meta"><NearTime at={invite.startAt} format={formatNearStart} /></p>
              </div>
            <InviteStatus status={invite.status} />
          </li>)}</ul>
        </section> : <EmptyState title="No past invites">Invites appear here when they end or are cancelled.</EmptyState>}
    </div>
    <Tray label="Create a quick invite" className="meetup-create-tray">
      <Button asChild><Link to="/c/$slug/meetups/quick-invites/new" params={params}><Icon name="plus" />New quick invite</Link></Button>
    </Tray>
    <UpdateNotice message="These invites were updated." resource={resource} focusAfter={views} />
  </UnsavedContext.Provider>;
}

export function QuickInviteDetails({ community, initial, messageAction }: {
  community: Community;
  initial: QuickInvite;
  messageAction?: InviteMessageAction;
}) {
  const resource = useRefreshedResource(initial, quickInvitePath(community.id, initial.id), quickInviteSchema, {
    failureMessage: "We couldn’t refresh this invite. Try again.",
  });
  const { report } = useLivePage("quick-invites", resource);
  if (resource.unavailable) return <PageUnavailable />;
  const start = new Date(resource.data.startAt);
  return <UnsavedContext.Provider value={report}>
    <PageHeader title={resource.data.title} eyebrow={community.name} ancestors={ancestors(community.slug)}
      lead={<div className="calendar-tile calendar-tile--lg" aria-hidden="true">
        <span className="calendar-tile-month">{start.toLocaleDateString(undefined, { month: "short" })}</span>
        <span className="calendar-tile-day">{start.toLocaleDateString(undefined, { day: "numeric" })}</span>
      </div>} />
    <InviteCard community={community} invite={resource.data} detail refresh={resource.refresh} onSaved={(saved) => resource.replace(() => saved)}
      {...(messageAction && { messageAction })} />
    <InlineError>{resource.refreshError}</InlineError>
    <UpdateNotice message="This invite was updated." resource={resource} />
  </UnsavedContext.Provider>;
}

function InviteCard({ community, invite, detail = false, refresh, onSaved, onProblem, messageAction }: {
  community: Community;
  invite: QuickInvite;
  detail?: boolean;
  refresh: () => Promise<void>;
  onSaved: (invite: QuickInvite) => void;
  /** Told why a change was refused, since the refresh that follows may take the card away. */
  onProblem?: (message: string) => void;
  messageAction?: InviteMessageAction;
}) {
  const path = quickInvitePath(community.id, invite.id);
  const now = useInviteTime([invite]);
  const current = invite.status === "active" && Date.parse(invite.startAt) <= now ? "ended" : invite.status;
  const action = useQuickInviteWrite();
  const [confirming, setConfirming] = useState(false);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const keepButton = useRef<HTMLButtonElement>(null);
  const slug = community.slug;
  const stale = (message: string) => {
    onProblem?.(message);
    return refresh();
  };
  useUnsaved(confirming && invite.isOrganizer && current === "active", action.pending);

  const interest = <QuickInviteInterest community={community} invite={invite} onChanged={onSaved} onStale={stale}
    {...(messageAction && { messageAction })} />;
  return <article className={detail ? "stack meetup-side-detail" : "stack-tight meetup-side-card"}>
    {!detail && <h2 className="reading-text"><Link className="item-title" to="/c/$slug/meetups/quick-invites/$inviteId" params={{ slug, inviteId: invite.id }}>{invite.title}</Link></h2>}
    <div className={detail ? "panel stack-tight" : "stack-tight"}>
      <div>
        {current !== "active" ? <InviteStatus status={current} />
          : <Chip tone={invite.isOrganizer ? "accent" : undefined}>{invite.isOrganizer ? "Your invite" : invite.interestCount + " interested"}</Chip>}
      </div>
      <p className="row"><Icon name="clock" size={16} />{detail
        ? <time dateTime={invite.startAt}>{formatMeetupStart(invite.startAt)}</time>
        : <NearTime at={invite.startAt} format={formatNearStart} />}</p>
      {current === "active" && <>
        <p className="reading-text">{quickInviteLocation(invite)}</p>
        <p className="meta">Organized by {invite.isOrganizer ? "you" : invite.organizer.displayName} · Closes at the start time</p>
      </>}
    </div>
    {current === "active" && <>
      {invite.isOrganizer ? <>
        <section className="stack-tight">
          <SectionHeading count={{ value: invite.interestCount, label: `${invite.interestCount} interested` }}>
            {detail ? <h2>Interested Members</h2> : <h3>Interested Members</h3>}
          </SectionHeading>
          {invite.roster && invite.roster.length > 0 && <ul className="row">{invite.roster.map((member) => <li key={member.id} className="row">
            <Avatar name={member.displayName} /><span>{member.displayName}</span>
          </li>)}</ul>}
          {invite.interestCount === 0 ? <p className="hint">No interest yet.</p>
            : hasFeature(community, "attendee-names") && <p className="hint">
              Only you see this list.{invite.roster && invite.roster.length < invite.interestCount ? " Some members keep their names private." : ""}
            </p>}
        </section>
        <div className="row">
          <Button asChild variant="secondary"><Link to="/c/$slug/meetups/quick-invites/$inviteId/edit" params={{ slug, inviteId: invite.id }}>Edit invite</Link></Button>
          <Button variant="quiet" ref={cancelButton} onClick={() => {
            setConfirming(true);
            window.requestAnimationFrame(() => keepButton.current?.focus());
          }}>Cancel invite</Button>
        </div>
        {confirming && <div className="stack-tight">
          <p className="reading-text">Cancel “{invite.title}”? Its Chat card will show that it was cancelled.</p>
          <div className="row">
            <Button variant="danger" disabled={action.pending} pending={action.pending} onClick={() => void action.write(path + "/cancel",
              "POST", { expectedVersion: invite.version }, "Invite cancelled", refresh, stale)}>Yes, cancel invite</Button>
            <Button variant="quiet" ref={keepButton} disabled={action.pending} onClick={() => {
              setConfirming(false);
              cancelButton.current?.focus();
            }}>Keep invite</Button>
          </div>
          <InlineError>{action.status.message}</InlineError>
        </div>}
      </> : detail ? <Tray label="Your interest">{interest}</Tray> : interest}
    </>}
  </article>;
}

function localDate(value: Date) {
  return new Date(value.getTime() - value.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

interface InviteDraft { title: string; date: string; time: string; online: boolean; place: string; address: string }

const inviteModes = [{ value: "in-person", label: "In person" }, { value: "online", label: "Online" }] as const;

function makeDraft(invite?: QuickInvite): InviteDraft {
  return {
    title: invite?.title ?? "", ...splitStart(localDate(invite ? new Date(invite.startAt) : new Date(Date.now() + 3_600_000))),
    online: invite?.mode === "online", place: invite?.place ?? "", address: invite?.address ?? "",
  };
}

/** The draft moved to the latest saved invite: fields the member changed keep their text, and the rest follow. */
function rebase(draft: InviteDraft, base: InviteDraft, latest: InviteDraft): InviteDraft {
  const field = <Key extends keyof InviteDraft>(key: Key) => draft[key] === base[key] ? latest[key] : draft[key];
  const start = draft.date === base.date && draft.time === base.time ? latest : draft;
  return { title: field("title"), date: start.date, time: start.time, online: field("online"), place: field("place"), address: field("address") };
}

const sameDraft = (one: InviteDraft, other: InviteDraft) => JSON.stringify(one) === JSON.stringify(other);

export function EditQuickInvite({ community, initial }: { community: Community; initial: QuickInvite }) {
  const resource = useRefreshedResource(initial, quickInvitePath(community.id, initial.id), quickInviteSchema, {
    failureMessage: "We couldn’t refresh this invite. Try again.", refreshOnFocus: false,
  });
  // Interest does not change what the form edits, so only a new version of the invite is announced.
  const { report } = useLivePage("quick-invites", resource, (fresh, shown) => fresh.version !== shown.version);
  if (resource.unavailable) return <PageUnavailable />;
  return <UnsavedContext.Provider value={report}>
    <QuickInviteForm community={community} latest={resource.data} refresh={resource.refresh} refreshError={resource.refreshError} />
    <UpdateNotice message="This invite was updated." resource={resource} />
  </UnsavedContext.Provider>;
}

export function QuickInviteForm({ community, latest, refresh, refreshError = "" }: {
  community: Community;
  latest?: QuickInvite;
  refresh?: () => Promise<void>;
  refreshError?: string;
}) {
  const router = useRouter();
  const action = useQuickInviteWrite();
  const [base, setBase] = useState(() => ({ draft: makeDraft(latest), version: latest?.version }));
  const [draft, setDraft] = useState(base.draft);
  const [kept, setKept] = useState(false);
  const [startError, setStartError] = useState("");
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!action.pending && Object.keys(action.status.fields).length) {
      form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    }
  }, [action.pending, action.status.fields]);
  const now = useInviteTime(latest ? [latest] : []);
  const params = { slug: community.slug };
  const { online } = draft;
  const start = new Date(joinStart(draft));
  const selectedStart = Number.isFinite(start.getTime()) ? start.toISOString() : undefined;
  const isClosed = latest && (!latest.isOrganizer || latest.status !== "active" || Date.parse(latest.startAt) <= now);
  const edited = !sameDraft(draft, base.draft);
  useUnsaved(edited || action.uncertain, action.pending);
  if (latest && latest.version !== base.version) {
    const next = makeDraft(latest);
    const rebased = rebase(draft, base.draft, next);
    setBase({ draft: next, version: latest.version });
    setDraft(rebased);
    setKept(!sameDraft(rebased, next));
  }

  const change = (changes: Partial<InviteDraft>) => setDraft((current) => ({ ...current, ...changes }));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (action.pending || action.uncertain) return;
    if (!quickInviteTimeAllowed(start.getTime(), Date.now())) {
      setStartError("Choose a start time in the next 24 hours.");
      form.current?.querySelector<HTMLElement>('[name="time"]')?.focus();
      return;
    }
    setStartError("");
    const fields = {
      title: draft.title,
      startAt: start.toISOString(),
      mode: online ? "online" : "in-person",
      place: online ? "" : draft.place,
      address: online ? "" : draft.address,
    };
    void action.write(quickInvitePath(community.id, latest?.id), latest ? "PATCH" : "POST",
      latest ? { ...fields, expectedVersion: base.version } : fields, latest ? "Invite updated" : "Invite posted", async (invite) => {
        await router.navigate({ to: "/c/$slug/meetups/quick-invites/$inviteId", params: { ...params, inviteId: invite.id } });
      }, refresh);
  }

  return <>
    <PageHeader plain title={latest ? "Edit Quick Invite" : "New Quick Invite"} eyebrow={community.name} ancestors={ancestors(params.slug)}>
      Choose a start time in the next 24 hours.
    </PageHeader>
    {isClosed ? <EmptyState title="This invite is unavailable for editing." /> : <form ref={form} className="form-stack meetup-form" onSubmit={submit} aria-busy={action.pending || undefined}
      data-release-editing={edited || action.pending || action.uncertain || undefined}>
      <fieldset className="form-stack meetup-fieldset" disabled={action.pending || action.uncertain}>
        <Field label="Title" error={action.status.fields.title?.[0]} controlProps={{
          name: "title", value: draft.title, required: true, maxLength: 120, placeholder: "Coffee in an hour?", onChange: (event) => change({ title: event.target.value }),
        }} />
        <div className="meetup-start">
          <Field label="Date" controlProps={{
            name: "date", type: "date", required: true, value: draft.date, onChange: (event) => change({ date: event.target.value }),
          }} />
          <Field label="Starts" error={startError || action.status.fields.startAt?.[0]} controlProps={{
            name: "time", type: "time", required: true, value: draft.time, onChange: (event) => change({ time: event.target.value }),
          }} />
        </div>
        <Segmented label="Where" value={online ? "online" : "in-person"} options={inviteModes} onChange={(mode) => change({ online: mode === "online" })} />
        <div hidden={online} className="stack-tight">
          <Field label="Place name" error={action.status.fields.place?.[0]} controlProps={{
            name: "place", value: draft.place, maxLength: 200, onChange: (event) => change({ place: event.target.value }),
          }} />
          <Field label="Address" error={action.status.fields.address?.[0]} controlProps={{
            name: "address", value: draft.address, maxLength: 300, onChange: (event) => change({ address: event.target.value }),
          }} />
          <p className="hint">Enter a place name, an address or both. Choose a public place.</p>
        </div>
      </fieldset>
      <p className="hint">Members of {community.name} will see this invite on Home{hasFeature(community, "chat") ? " and in Community Chat" : ""}. It closes at the start time.</p>
      <div role="status">{kept && <p className="hint">Showing the latest invite with your unsaved changes.</p>}</div>
      <Tray label={latest ? "Save this invite" : "Post this invite"} className="meetup-tray">
        <InlineError>{action.status.message}</InlineError>
        <InlineError>{refreshError}</InlineError>
        <div className="meetup-tray-row">
          <p className="meetup-tray-summary">
            {selectedStart
              ? <strong><time dateTime={selectedStart}>{formatMeetupStart(selectedStart)}</time></strong>
              : <strong>Choose a start time</strong>}
            <span className="meta">{online ? "Online" : "In person"}</span>
          </p>
          {action.uncertain
            ? <Button type="button" disabled={action.pending} pending={action.pending} onClick={() => void action.retry()}>Retry save</Button>
            : <Button type="submit" disabled={action.pending} pending={action.pending}>{latest ? "Save changes" : "Post invite"}</Button>}
          <Button asChild variant="quiet"><Link to="/c/$slug/meetups/quick-invites" params={params}>Cancel</Link></Button>
        </div>
      </Tray>
    </form>}
  </>;
}
