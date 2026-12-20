import { Link, useRouter } from "@tanstack/react-router";
import { useContext, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { activityIdeasSchema, activityIdeaSchema } from "@folkstead/contracts/activity-idea";
import type { ActivityIdea } from "@folkstead/contracts/activity-idea";
import type { Community } from "@folkstead/contracts/community";
import { meetupWriteResultSchema } from "@folkstead/contracts/meetup";
import { Button, Chip, EmptyState, Field, InlineError, Notice, PageHeader, Segmented } from "@folkstead/ui/controls";
import { Icon } from "@folkstead/ui/icons";
import { Tray } from "@folkstead/ui/tray";
import { accessDenied, api, ApiError, NoticeContext, PageUnavailable, routeResourceError, UnsavedContext, UpdateNotice, useAction, useCreateOperation, useLivePage, useRefreshedResource, useUnsaved } from "#platform/web";
import { ideaAncestors, ideasPath } from "./activity-ideas-links";

export function loadIdeas(communityId: string, signal: AbortSignal) {
  return api(ideasPath(communityId), activityIdeasSchema, { signal }).catch(routeResourceError);
}

export function loadIdea(communityId: string, id: string, signal: AbortSignal) {
  return api(ideasPath(communityId, id), activityIdeaSchema, { signal }).catch(routeResourceError);
}

const refreshOptions = { failureMessage: "We couldn’t refresh activity ideas. Try refreshing again." };
const views = [{ value: "open", label: "Open" }, { value: "closed", label: "Closed" }] as const;
const closedLabels = { closed: "Closed by author", expired: "Expired", converted: "Meetup proposed" };

function useIdeaExpiry(ideas: readonly ActivityIdea[], refresh: () => Promise<void>) {
  const next = ideas.reduce((earliest, idea) => idea.state === "open" ? Math.min(earliest, Date.parse(idea.expiresAt)) : earliest, Infinity);
  const refreshRef = useRef(refresh);
  useEffect(() => { refreshRef.current = refresh; });
  useEffect(() => {
    if (!Number.isFinite(next)) return;
    let timer = 0;
    function schedule() {
      const left = next - Date.now();
      timer = window.setTimeout(() => {
        if (Date.now() < next) schedule();
        else void refreshRef.current();
      }, Math.min(Math.max(left, 0), 2_147_483_647));
    }
    schedule();
    return () => window.clearTimeout(timer);
  }, [next]);
}

export function ActivityIdeas({ community, initial }: { community: Community; initial: ActivityIdea[] }) {
  const [view, setView] = useState<"open" | "closed">("open");
  const [conflict, setConflict] = useState<{ ideaId: string; message: string }>();
  const resource = useRefreshedResource(initial, ideasPath(community.id), activityIdeasSchema, refreshOptions);
  const { report } = useLivePage("activity-ideas", resource);
  const filters = useRef<HTMLDivElement>(null);
  useIdeaExpiry(resource.data, resource.refresh);
  if (resource.unavailable) return <PageUnavailable />;
  const items = resource.data.filter((idea) => (idea.state === "open") === (view === "open"));

  return <UnsavedContext.Provider value={report}>
    <PageHeader eyebrow={community.name} title="Activity Ideas" ancestors={ideaAncestors(community.slug)}>
      Only the interest count is shared. RSVP separately when an idea becomes a meetup.
    </PageHeader>
    <div className="stack">
      <div className="row spread meetup-toolbar">
        <div ref={filters} tabIndex={-1}>
          <Segmented label="Idea views" value={view} options={views} onChange={(next) => {
            setConflict(undefined);
            setView(next);
          }} />
        </div>
        <Button variant="quiet" pending={resource.refreshing} onClick={() => void resource.refresh()}>Refresh</Button>
      </div>
      {conflict && !items.some(({ id }) => id === conflict.ideaId) && <InlineError>{conflict.message}</InlineError>}
      <div className="stack" aria-busy={resource.refreshing}>
        <RefreshError message={resource.refreshError} />
        {items.length ? <ul className="panel meetup-side-list" aria-label={view === "open" ? "Open ideas" : "Closed ideas"}>
          {items.map((idea) => <li key={idea.id}><IdeaCard idea={idea} community={community} refresh={resource.refresh}
          blocked={resource.refreshing || !!resource.refreshError}
          onConflict={(message) => setConflict(message ? { ideaId: idea.id, message } : undefined)} onClosed={() => {
            setView("closed");
            filters.current?.focus();
          }} /></li>)}
        </ul>
          : <EmptyState title={view === "open" ? "No open ideas" : "No closed ideas"}>
            {view === "open" ? "Suggest an activity to see who’s interested." : "Closed and expired ideas appear here."}
          </EmptyState>}
      </div>
    </div>
    <Tray label="Create an activity idea" className="meetup-create-tray">
      <Button asChild><Link to="/c/$slug/meetups/ideas/new" params={{ slug: community.slug }}><Icon name="plus" />Suggest an activity</Link></Button>
    </Tray>
    <UpdateNotice message="These ideas were updated." resource={resource} focusAfter={filters} />
  </UnsavedContext.Provider>;
}

export function ActivityIdeaDetails({ community, initial }: { community: Community; initial: ActivityIdea }) {
  const resource = useRefreshedResource(initial, ideasPath(community.id, initial.id), activityIdeaSchema, refreshOptions);
  const { report } = useLivePage("activity-ideas", resource);
  const refreshButton = useRef<HTMLButtonElement>(null);
  useIdeaExpiry([resource.data], resource.refresh);
  if (resource.unavailable) return <PageUnavailable />;
  return <UnsavedContext.Provider value={report}>
    <PageHeader title={resource.data.title} eyebrow={community.name} ancestors={ideaAncestors(community.slug, true)} actions={[{
      label: "Refresh", icon: "refresh", variant: "quiet", pending: resource.refreshing, onSelect: () => void resource.refresh(), controlRef: refreshButton,
    }]} />
    <div className="stack">
      <RefreshError message={resource.refreshError} />
      <IdeaCard detail idea={resource.data} community={community} refresh={resource.refresh} blocked={resource.refreshing || !!resource.refreshError} />
    </div>
    <UpdateNotice message="This idea was updated." resource={resource} focusAfter={refreshButton} />
  </UnsavedContext.Provider>;
}

function RefreshError({ message }: { message: string }) {
  return <p role="status" className="hint activity-idea-refresh">{message}</p>;
}

export function SuggestActivity({ community }: { community: Community }) {
  const router = useRouter();
  const notice = useContext(NoticeContext);
  const action = useAction();
  const operation = useCreateOperation();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!action.pending && Object.keys(action.status.fields).length) {
      form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    }
  }, [action.pending, action.status.fields]);
  const params = { slug: community.slug };
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!title.trim()) {
      action.setStatus({ message: "Check the highlighted fields.", fields: { title: ["Enter a title."] } });
      return;
    }
    const path = ideasPath(community.id);
    void action.run(async (current) => {
      try {
        const { id } = await api(path, meetupWriteResultSchema, operation.request({ title: title.trim(), description: description.trim() }));
        operation.complete();
        if (!current()) return;
        notice("Idea posted.");
        await router.navigate({ to: "/c/$slug/meetups/ideas/$ideaId", params: { ...params, ideaId: id }, replace: true });
      } catch (error) {
        if (current() && accessDenied(error)) await router.invalidate();
        else throw error;
      }
    });
  }
  return <>
    <PageHeader plain title="Suggest an Activity" eyebrow={community.name} ancestors={ideaAncestors(community.slug, true)} />
    <form ref={form} className="form-stack meetup-form" onSubmit={submit} aria-busy={action.pending}
      data-release-editing={Boolean(title || description) || action.pending || undefined} noValidate>
      <Field label="Title" error={action.status.fields.title?.[0]} controlProps={{
        value: title, maxLength: 120, required: true, disabled: action.pending, onChange: (event) => setTitle(event.target.value),
      }} />
      <Field as="textarea" label="Description (optional)" error={action.status.fields.description?.[0]} controlProps={{
        value: description, maxLength: 3_000, rows: 4, disabled: action.pending, onChange: (event) => setDescription(event.target.value),
      }} />
      <p className="hint">Members of {community.name} can see your idea. It closes after 30 days, when you close it, or when it becomes a meetup.</p>
      <Tray label="Post this idea" className="meetup-tray">
        <InlineError>{action.status.message}</InlineError>
        <div className="meetup-tray-row">
          <p className="meetup-tray-summary">
            {title.trim() ? <strong className="activity-idea-tray-title">{title.trim()}</strong> : <span className="hint">Add a title to post</span>}
          </p>
          <Button type="submit" pending={action.pending}>Post idea</Button>
          <Button asChild variant="quiet"><Link to="/c/$slug/meetups/ideas" params={params}>Cancel</Link></Button>
        </div>
      </Tray>
    </form>
  </>;
}

function ideaConflict(error: unknown, detail: boolean | undefined) {
  if (!(error instanceof ApiError)) return undefined;
  switch (error.code) {
    case "ACTIVITY_IDEA_ORGANIZER_TAKEN": return "Another member has already offered to organize this idea.";
    case "MEETUP_IDEA_STALE": return "This idea changed. Review the latest details before trying again.";
    case "MEETUP_IDEA_UNAVAILABLE": return detail
      ? "This idea is closed. Return to Activity Ideas to browse open ideas."
      : "This idea is closed. Look for it under Closed.";
    default: return undefined;
  }
}

function IdeaCard({ idea, community, blocked, refresh, detail, onConflict, onClosed }: {
  idea: ActivityIdea;
  community: Community;
  blocked: boolean;
  refresh: () => Promise<void>;
  detail?: boolean;
  onConflict?: (message: string) => void;
  onClosed?: () => void;
}) {
  const { id, title, description, state, interested, version, expiresAt, canConvert, canOrganize, canClose, meetupId } = idea;
  const params = { slug: community.slug };
  const notice = useContext(NoticeContext);
  const action = useAction();
  const [pending, setPending] = useState<"interest" | "volunteer" | "close">();
  const [closingVersion, setClosingVersion] = useState<number>();
  const heading = useRef<HTMLElement>(null);
  const keepOpen = useRef<HTMLButtonElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const open = state === "open";
  const disabled = blocked || action.pending;
  const confirmClose = canClose && closingVersion === version;
  useUnsaved(confirmClose, action.pending);
  useEffect(() => { if (confirmClose) keepOpen.current?.focus(); }, [confirmClose]);

  function update(operation: NonNullable<typeof pending>, body: object, message: string) {
    if (disabled) return;
    setPending(operation);
    onConflict?.("");
    void action.run(async (current) => {
      const path = ideasPath(community.id, id) + "/" + operation;
      try {
        await api(path, meetupWriteResultSchema, {
          method: operation === "close" ? "POST" : "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
      } catch (error) {
        if (current()) {
          const conflict = ideaConflict(error, detail);
          if (conflict) {
            action.setStatus({ message: conflict, fields: {} });
            onConflict?.(conflict);
          }
          await refresh();
          if (conflict) return;
        }
        throw error;
      }
      if (!current()) return;
      notice(message);
      if (operation !== "interest") heading.current?.focus();
      if (operation === "close") {
        setClosingVersion(undefined);
        onClosed?.();
      }
      await refresh();
    });
  }

  const expiry = new Date(expiresAt);
  return <article className={detail ? "stack meetup-side-detail activity-idea" : "stack-tight meetup-side-card activity-idea"}
    aria-label={title} aria-busy={action.pending} tabIndex={-1} ref={heading}>
    <div className={detail ? "panel stack-tight" : "stack-tight"}>
      <div className="row spread">
        {!detail && <h2><Link className="item-title" to="/c/$slug/meetups/ideas/$ideaId" params={{ ...params, ideaId: id }}>{title}</Link></h2>}
        <Chip role="status">{idea.interestCount} interested</Chip>
      </div>
      <p className="meta">Suggested by {canClose ? "you" : idea.authorName}{open && <>
        {" · Closes "}<time dateTime={expiresAt}>{expiry.toLocaleDateString(undefined, { month: "short", day: "numeric" })}</time>
      </>}</p>
    </div>
    {description && <p className="reading-text">{description}</p>}
    {open ? <>
      <p>{canConvert ? "You offered to organize." : idea.organizerName ? idea.organizerName + " offered to organize."
        : idea.hasOrganizer ? "A member offered to organize." : "Looking for an organizer"}</p>
      <div className="row">
        <Button type="button" className="activity-idea-interest" variant={interested ? "primary" : "secondary"} aria-pressed={interested} aria-disabled={disabled}
          pending={action.pending && pending === "interest"} onClick={() =>
            update("interest", { interested: !interested }, interested ? "Interest withdrawn." : "Interest saved.")}>
          <Icon name="check" size={16} className="activity-idea-interest-mark" />I’m interested
        </Button>
        {canConvert && (disabled ? <Button disabled>Create Meetup from idea</Button>
          : <Button asChild><Link to="/c/$slug/meetups/new" params={params} search={{ idea: id }}>Create Meetup from idea</Link></Button>)}
        {(canOrganize || canConvert) && <Button type="button" variant={canConvert ? "quiet" : "secondary"} disabled={disabled}
          pending={action.pending && pending === "volunteer"} onClick={() =>
            update("volunteer", { volunteering: !canConvert, expectedVersion: version }, canConvert ? "You stepped back." : "You offered to organize.")}>
          {canConvert ? "Step back" : "I can organize"}
        </Button>}
        {canClose && <Button type="button" variant="quiet" ref={close} disabled={disabled || confirmClose}
          onClick={() => setClosingVersion(version)}>Close idea</Button>}
      </div>
      {confirmClose && <Notice tone="danger" className="stack-tight">
        <p>Close “{title}”? Members won’t be able to offer to organize or show interest.</p>
        <div className="row">
          <Button variant="quiet" ref={keepOpen} disabled={disabled} onClick={() => {
            setClosingVersion(undefined);
            window.requestAnimationFrame(() => close.current?.focus());
          }}>Keep open</Button>
          <Button variant="danger" disabled={disabled} pending={action.pending && pending === "close"}
            onClick={() => update("close", { expectedVersion: closingVersion }, "Idea closed.")}>Close idea</Button>
        </div>
      </Notice>}
    </> : <>
      <div><Chip>{closedLabels[state]}</Chip></div>
      {state === "expired" && <p className="hint">Closed after 30 days.</p>}
      {meetupId && <>
        <p className="hint">Interested earlier? RSVP separately on the meetup.</p>
        <div><Button asChild variant="secondary"><Link to="/c/$slug/meetups/$meetupId" params={{ ...params, meetupId }}>View meetup</Link></Button></div>
      </>}
    </>}
    <InlineError>{action.status.message}</InlineError>
  </article>;
}
