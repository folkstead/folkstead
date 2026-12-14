import { Link, useRouter } from "@tanstack/react-router";
import { useRef, useState } from "react";
import type { FormEvent } from "react";
import type { Community } from "@folkstead/contracts/community";
import { hasFeature } from "@folkstead/contracts/features";
import { quickInviteSchema, quickInvitesSchema, quickInviteTimeAllowed } from "@folkstead/contracts/quick-invite";
import type { QuickInvite, QuickInvites } from "@folkstead/contracts/quick-invite";
import { Avatar, Button, Chip, EmptyState, Field, InlineError, PageHeader } from "@folkstead/ui/controls";
import { Icon } from "@folkstead/ui/icons";
import { api, formText, useRefreshedResource } from "#platform/web";
import "./meetups.css";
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

function InviteTime({ startAt }: { startAt: string }) {
  return <time dateTime={startAt}>{formatMeetupStart(startAt)}</time>;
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
  const router = useRouter();
  const params = { slug: community.slug };
  const now = useInviteTime(initial.active);
  const active = initial.active.filter(({ startAt }) => Date.parse(startAt) > now);
  const history = [
    ...initial.active.filter(({ startAt }) => Date.parse(startAt) <= now).reverse().map((item) => ({ ...item, status: "ended" as const })),
    ...initial.history,
  ];
  const refresh = async () => { await router.invalidate(); };
  return <>
    <PageHeader title="Quick Invites" eyebrow={community.name} ancestors={meetupAncestors(community.slug)} barAction="plus"
      actions={<Button asChild><Link to="/c/$slug/meetups/quick-invites/new" params={params}>New quick invite</Link></Button>}>
      Find company for something starting in the next 24 hours.
    </PageHeader>
    <div className="stack">
      <div className="row"><nav className="segmented" aria-label="Quick invite views">
        <Link to="/c/$slug/meetups/quick-invites" params={params} search={{}} aria-current={view === "active" ? "page" : undefined}>Active</Link>
        <Link to="/c/$slug/meetups/quick-invites" params={params} search={{ view: "history" }} aria-current={view === "history" ? "page" : undefined}>History</Link>
      </nav></div>
      {view === "active" ? active.length ? active.map((invite) => (
        <InviteCard key={invite.id} community={community} initial={invite} onChanged={refresh} {...(messageAction && { messageAction })} />
      )) : <EmptyState title="No active invites">Invite someone to join you in the next 24 hours.</EmptyState>
        : history.length ? <section className="panel stack-tight"><h2>History</h2>
          <ul className="item-rows">{history.map((invite) => <li key={invite.id} className="row spread">
            <div className="stack-tight">
              <Link className="item-title reading-text" to="/c/$slug/meetups/quick-invites/$inviteId" params={{ ...params, inviteId: invite.id }}>{invite.title}</Link>
              <p className="meta"><InviteTime startAt={invite.startAt} /></p>
              </div>
            <InviteStatus status={invite.status} />
          </li>)}</ul>
        </section> : <EmptyState title="No past invites">Invites appear here when they end or are cancelled.</EmptyState>}
    </div>
  </>;
}

export function QuickInviteDetails({ community, initial, messageAction }: {
  community: Community;
  initial: QuickInvite;
  messageAction?: InviteMessageAction;
}) {
  const router = useRouter();
  return <>
    <PageHeader title={initial.title} eyebrow={community.name} ancestors={ancestors(community.slug)} />
    <InviteCard community={community} initial={initial} detail onChanged={async () => { await router.invalidate(); }}
      {...(messageAction && { messageAction })} />
  </>;
}

function InviteCard({ community, initial, detail = false, onChanged, messageAction }: {
  community: Community;
  initial: QuickInvite;
  detail?: boolean;
  onChanged: () => Promise<void>;
  messageAction?: InviteMessageAction;
}) {
  const path = quickInvitePath(community.id, initial.id);
  const resource = useRefreshedResource(initial, path, quickInviteSchema, { failureMessage: "We couldn’t refresh this invite. Try again." });
  const invite = resource.data;
  const now = useInviteTime([invite]);
  const current = invite.status === "active" && Date.parse(invite.startAt) <= now ? "ended" : invite.status;
  const action = useQuickInviteWrite();
  const [confirming, setConfirming] = useState(false);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const keepButton = useRef<HTMLButtonElement>(null);
  const slug = community.slug;

  if (resource.unavailable) return <EmptyState title="This invite is unavailable." />;
  return <article className="panel stack-tight">
    <div className="row spread">
      {!detail && <h2 className="reading-text"><Link to="/c/$slug/meetups/quick-invites/$inviteId" params={{ slug, inviteId: invite.id }}>{invite.title}</Link></h2>}
      {current !== "active" ? <InviteStatus status={current} />
        : <Chip tone={invite.isOrganizer ? "accent" : undefined}>{invite.isOrganizer ? "Your invite" : invite.interestCount + " interested"}</Chip>}
    </div>
    <p className="row"><Icon name="clock" size={16} /><InviteTime startAt={invite.startAt} /></p>
    {current === "active" && <>
      <p className="reading-text">{quickInviteLocation(invite)}</p>
      <p className="meta">Organized by {invite.isOrganizer ? "you" : invite.organizer.displayName} · Closes at the start time</p>
      {invite.isOrganizer ? <>
        <section className="stack-tight">
          {detail ? <h2>Interested Members · {invite.interestCount}</h2> : <h3>Interested Members · {invite.interestCount}</h3>}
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
              "POST", { expectedVersion: invite.version }, "Invite cancelled", onChanged, resource.refresh)}>Yes, cancel invite</Button>
            <Button variant="quiet" ref={keepButton} disabled={action.pending} onClick={() => {
              setConfirming(false);
              cancelButton.current?.focus();
            }}>Keep invite</Button>
          </div>
          <InlineError>{action.status.message}</InlineError>
        </div>}
      </> : <QuickInviteInterest community={community} invite={invite} onChanged={resource.refresh}
        onStale={resource.refresh} {...(messageAction && { messageAction })} />}
    </>}
    <InlineError>{resource.refreshError}</InlineError>
  </article>;
}

function localDate(value: Date) {
  return new Date(value.getTime() - value.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function QuickInviteForm({ community, initial }: { community: Community; initial?: QuickInvite }) {
  const router = useRouter();
  const action = useQuickInviteWrite();
  const [online, setOnline] = useState(initial?.mode === "online");
  const [startError, setStartError] = useState("");
  const now = useInviteTime(initial ? [initial] : []);
  const params = { slug: community.slug };
  const isClosed = initial && (!initial.isOrganizer || initial.status !== "active" || Date.parse(initial.startAt) <= now);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (action.pending || action.uncertain) return;
    const data = new FormData(event.currentTarget);
    const start = new Date(formText(data, "start"));
    if (!quickInviteTimeAllowed(start.getTime(), Date.now())) {
      setStartError("Choose a start time in the next 24 hours.");
      return;
    }
    setStartError("");
    const fields = {
      title: formText(data, "title"),
      startAt: start.toISOString(),
      mode: online ? "online" : "in-person",
      place: online ? "" : formText(data, "place"),
      address: online ? "" : formText(data, "address"),
    };
    void action.write(quickInvitePath(community.id, initial?.id), initial ? "PATCH" : "POST",
      initial ? { ...fields, expectedVersion: initial.version } : fields, initial ? "Invite updated" : "Invite posted", async (invite) => {
        await router.navigate({ to: "/c/$slug/meetups/quick-invites/$inviteId", params: { ...params, inviteId: invite.id } });
      });
  }

  return <>
    <PageHeader title={initial ? "Edit Quick Invite" : "New Quick Invite"} eyebrow={community.name} ancestors={ancestors(params.slug)}>
      Choose a start time in the next 24 hours.
    </PageHeader>
    {isClosed ? <EmptyState title="This invite is unavailable for editing." /> : <form className="panel form-stack" onSubmit={submit} aria-busy={action.pending || undefined}>
      <fieldset className="form-stack meetup-fieldset" disabled={action.pending || action.uncertain}>
        <Field label="Title" error={action.status.fields.title?.[0]} controlProps={{ name: "title", defaultValue: initial?.title, required: true, maxLength: 120, placeholder: "Coffee in an hour?" }} />
        <Field label="Start time" error={startError || action.status.fields.startAt?.[0]} controlProps={{
          name: "start", type: "datetime-local", required: true, defaultValue: localDate(initial ? new Date(initial.startAt) : new Date(Date.now() + 3_600_000)),
        }} />
        <Field label="Where" as="select" controlProps={{ value: online ? "online" : "in-person", onChange: (event) => setOnline(event.target.value === "online"),
          children: <><option value="in-person">In person</option><option value="online">Online</option></>,
        }} />
        <div hidden={online} className="stack-tight">
          <Field label="Place name" error={action.status.fields.place?.[0]} controlProps={{ name: "place", defaultValue: initial?.place, maxLength: 200 }} />
          <Field label="Address" error={action.status.fields.address?.[0]} controlProps={{ name: "address", defaultValue: initial?.address, maxLength: 300 }} />
          <p className="hint">Enter a place name, an address or both. Choose a public place.</p>
        </div>
      </fieldset>
      <p className="hint">Members of {community.name} will see this invite on Home{hasFeature(community, "chat") ? " and in Community Chat" : ""}. It closes at the start time.</p>
      <InlineError>{action.status.message}</InlineError>
      <div className="row">
        {action.uncertain
          ? <Button type="button" disabled={action.pending} pending={action.pending} onClick={() => void action.retry()}>Retry save</Button>
          : <Button type="submit" disabled={action.pending} pending={action.pending}>{initial ? "Save changes" : "Post invite"}</Button>}
        <Button asChild variant="quiet"><Link to="/c/$slug/meetups/quick-invites" params={params}>Cancel</Link></Button>
      </div>
    </form>}
  </>;
}
