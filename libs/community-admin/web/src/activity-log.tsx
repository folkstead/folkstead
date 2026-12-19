import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import type { FormEvent } from "react";
import { activityPageSchema, activityRetentionDays } from "@folkstead/contracts/activity-log";
import type { ActivityEntry, ActivityPage, ActivitySearch } from "@folkstead/contracts/activity-log";
import type { Community } from "@folkstead/contracts/community";
import { Button, EmptyState, Field, InlineError, PageHeader, Spinner } from "@folkstead/ui/controls";
import { accessDenied, api, communityPath, formatPostedAt, jsonPost, useAction, useLoad, useOlderPages } from "#platform/web";
import { AdminSection } from "./community-admin";

const activityLabels: Record<ActivityEntry["kind"], string> = {
  "member-joined": "Member joined",
  "name-changed": "Display name changed",
  "photo-changed": "Profile photo changed",
  "admin-granted": "Admin appointed",
  "admin-revoked": "Admin access removed",
  "member-suspended": "Member suspended",
  "member-restored": "Member restored",
  "member-removed": "Member removed for good",
  "message-removed": "Chat message removed",
  "announcement-removed": "Announcement removed",
  "meetup-cancelled": "Meetup cancelled",
  "meetup-removed": "Meetup removed",
  "meetup-photo-removed": "Meetup photo removed",
  "password-reset-link-issued": "Password reset link created",
};

function loadActivity(communityId: string, search: ActivitySearch, signal?: AbortSignal) {
  return api(communityPath(communityId) + "/admin/activity/search", activityPageSchema, { ...jsonPost(search), cache: "no-store", signal: signal ?? null });
}

export function ActivityLogPage({ community }: { community: Community }) {
  const router = useRouter();
  const [draft, setDraft] = useState("");
  const [search, setSearch] = useState({ name: "", revision: 0 });
  const [denied, setDenied] = useState(false);
  async function checkAccess(error: unknown) {
    if (!accessDenied(error)) return;
    setDenied(true);
    await router.invalidate();
  }
  const load = useLoad((signal) => loadActivity(community.id, { name: search.name }, signal), {
    key: String(search.revision), refreshOnFocus: true, onError: checkAccess,
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSearch({ name: draft.trim(), revision: search.revision + 1 });
  }

  return <AdminSection slug={community.slug}>
    <PageHeader plain eyebrow={community.name} title="Activity Log">Membership and moderation activity from the last {activityRetentionDays} days.</PageHeader>
    {denied ? <EmptyState title="Activity Log unavailable" /> : <div className="stack">
      <form className="activity-search" aria-label="Search activity" onSubmit={submit}>
        <Field label="Display name" hint="Enter a full current or former display name." controlProps={{
          type: "search", maxLength: 60, autoComplete: "off", value: draft, onChange: (event) => setDraft(event.target.value),
        }} />
        <div><Button type="submit" pending={load.state.status === "loading" && search.revision > 0}>Search</Button></div>
      </form>
      {load.state.status === "loading" && <div className="loading-center"><Spinner label="Loading activity" /></div>}
      {load.state.status === "error" && <div className="stack-tight">
        <InlineError>We couldn’t load activity. Try again.</InlineError>
        <div><Button type="button" variant="secondary" pending={load.reloading} onClick={load.reload}>Retry</Button></div>
      </div>}
      {load.state.status === "ready" && <ActivityResults initial={load.state.data} refreshing={load.reloading}
        searched={Boolean(search.name)} loadMore={(before) => loadActivity(community.id, { name: search.name, before })} checkAccess={checkAccess} />}
    </div>}
  </AdminSection>;
}

function ActivityResults({ initial, refreshing, searched, loadMore, checkAccess }: {
  initial: ActivityPage;
  refreshing: boolean;
  searched: boolean;
  loadMore: (before: string) => Promise<ActivityPage>;
  checkAccess: (error: unknown) => Promise<void>;
}) {
  const pages = useOlderPages(initial);
  const action = useAction();
  const more = () => {
    const before = pages.nextCursor;
    if (before === null) return;
    void action.run(async (isCurrent) => {
      try {
        const next = await loadMore(before);
        if (isCurrent()) pages.append(next);
      } catch (error) {
        if (isCurrent()) await checkAccess(error);
        throw error;
      }
    }, "We couldn’t load more activity. Try again.");
  };

  if (!pages.items.length) return <div role="status"><EmptyState title={searched ? "No matching activity" : "No recent activity"}>
    {searched ? "Check the spelling or try another name." : "New membership and moderation activity will appear here."}
  </EmptyState></div>;

  return <section className="stack" aria-label="Recent activity" aria-busy={action.pending || refreshing}>
    <p className="sr-only" role="status">{pages.items.length} activity entries shown</p>
    <ol className="panel item-rows activity-rows" aria-label="Activity entries">
      {pages.items.map((entry) => <li key={entry.id}>
        <div className="activity-entry-heading">
          <strong className="item-title">{activityLabels[entry.kind]}</strong>
          <time className="meta" dateTime={entry.createdAt}>{formatPostedAt(entry.createdAt)}</time>
        </div>
        <p className="hint">{entry.previousName ? <>{entry.previousName} → {entry.subjectName}</>
          : <>Member: {entry.subjectName}</>}{!entry.self && <> · By {entry.actorName}</>}</p>
        {entry.reason && <p className="hint">Reason: {entry.reason}</p>}
      </li>)}
    </ol>
    <InlineError>{action.status.message}</InlineError>
    {pages.nextCursor && <div><Button type="button" variant="secondary" disabled={refreshing} pending={action.pending} onClick={more}>Load more</Button></div>}
  </section>;
}
