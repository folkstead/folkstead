import { Link, useRouter } from "@tanstack/react-router";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { communitiesDashboardSchema, dashboardMeetupLimit } from "#communities/contracts";
import type { CommunitiesDashboard } from "#communities/contracts";
import { Button, ChevronIcon, EmptyState, InlineError, PageHeader, SectionHeading, Skeleton, SkeletonList, SkeletonRegion, UnreadCount } from "@folkstead/ui/controls";
import { usePhone } from "@folkstead/ui/media-query";
import { Agenda, AgendaSkeleton, api, ApiError, CommunityMark, communityLogo, rememberCount, ReplyChip, sessionSchema, skeletonCount } from "#platform/web";
import type { AgendaRow, ReplyState } from "#platform/web";
import { mergeUnread, mergeWeek, weekTotals } from "./your-week";
import type { WeekMeetup } from "./your-week";

/**
 * `refreshing` keeps the last data on screen while a newer copy loads; a skeleton shows only when there is none.
 * `outdated` is a failed refresh: the data stays on screen, with a way to try again.
 */
type DashboardLoad = { status: "loading" | "error" | "retrying" } | { status: "ready" | "refreshing" | "outdated"; data: CommunitiesDashboard };

function loadedData(load: DashboardLoad): CommunitiesDashboard | undefined {
  return "data" in load ? load.data : undefined;
}

function keepData(load: DashboardLoad): DashboardLoad {
  return "data" in load ? { status: "refreshing", data: load.data } : { status: "loading" };
}
const dashboardPath = "/api/me/communities/dashboard";

type View = "agenda" | "needs-reply" | "unread";

/** A number and its noun, which stand out and stay on one line. */
function Count({ value, one, many }: { value: number; one: string; many: string }) {
  return <b>{value}{"\u00a0"}{value === 1 ? one : many}</b>;
}

/** What waits across the communities, in one sentence. A part with nothing to say is left out. */
function WeekSummary({ data }: { data: CommunitiesDashboard }) {
  const totals = weekTotals(data);
  const unread = mergeUnread(data).length;
  const parts = [
    totals.needsReply > 0 && <Fragment key="replies"><Count value={totals.needsReply} one="reply" many="replies" /> needed</Fragment>,
    totals.upcoming > 0 && <Fragment key="meetups"><Count value={totals.upcoming} one="meetup" many="meetups" /> coming up</Fragment>,
    unread > 0 && <Fragment key="unread">{totals.needsReply + totals.upcoming > 0 ? "unread" : "Unread"} in <Count value={unread} one="community" many="communities" /></Fragment>,
  ].filter((part) => part !== false);
  if (parts.length === 0) return <>You’re all caught up.</>;
  return <>{parts.map((part, index) => <Fragment key={index}>{index > 0 && " · "}{part}</Fragment>)}</>;
}

/** The segmented switch, with the server's totals. Unread has its own column on wider screens, so it is a view only on phones. */
function ViewSwitch({ view, data, phone, onChange }: { view: View; data: CommunitiesDashboard | undefined; phone: boolean; onChange: (view: View) => void }) {
  const needsReply = data ? weekTotals(data).needsReply : 0;
  const unread = data ? mergeUnread(data).length : 0;
  const options: { value: View; label: string; count: number; one: string; many: string }[] = [
    { value: "agenda", label: "Agenda", count: 0, one: "", many: "" },
    { value: "needs-reply", label: "Needs reply", count: needsReply, one: "meetup", many: "meetups" },
  ];
  if (phone) options.push({ value: "unread", label: "Unread", count: unread, one: "community", many: "communities" });
  return (
    <div className="segmented dashboard-views" role="group" aria-label="Show">
      {options.map(({ value, label, count, one, many }) => (
        <button key={value} type="button" aria-pressed={value === view} onClick={() => onChange(value)}>
          {label}
          {count > 0 && <><UnreadCount>{count > 99 ? "99+" : count}</UnreadCount><span className="sr-only"> {count} {count === 1 ? one : many}</span></>}
        </button>
      ))}
    </div>
  );
}

function agendaRow({ meetup, needsReply }: WeekMeetup): AgendaRow {
  const reply: ReplyState | undefined = needsReply ? "needed" : meetup.viewerIsOrganizer ? "organizing" : meetup.ownAnswer ?? undefined;
  return {
    id: meetup.id,
    startAt: meetup.startAt,
    title: meetup.title,
    link: <Link to="/c/$slug/meetups/$meetupId" params={{ slug: meetup.communitySlug, meetupId: meetup.id }} />,
    community: {
      id: meetup.communityId, name: meetup.communityName, theme: meetup.communityTheme, hasLogo: meetup.communityHasLogo,
      ...(meetup.communityLogoVersion && { logoVersion: meetup.communityLogoVersion }),
    },
    ...(reply && { chip: <ReplyChip state={reply} /> }),
  };
}

function WeekAgenda({ data, replies }: { data: CommunitiesDashboard; replies: boolean }) {
  if (replies) {
    const total = weekTotals(data).needsReply;
    if (data.needsReply.length === 0) return <EmptyState title="No replies needed" headingLevel={3}>Meetups that need your answer show here.</EmptyState>;
    return <>
      <Agenda rows={data.needsReply.map((meetup) => agendaRow({ meetup, needsReply: true }))} />
      {total > data.needsReply.length && <p className="hint dashboard-cut">Showing the next {data.needsReply.length} of {total}. More appear as you reply.</p>}
    </>;
  }
  const { meetups, cut } = mergeWeek(data);
  if (meetups.length === 0) return <EmptyState title="No upcoming meetups" headingLevel={3}>Meetups from all your communities show here.</EmptyState>;
  return <>
    <Agenda rows={meetups.map(agendaRow)} />
    {cut && <p className="hint dashboard-cut">This list ends here. Open a community to see its later meetups.</p>}
  </>;
}

function UnreadSection({ data, busy }: {
  /** Undefined while the dashboard loads. */
  data: CommunitiesDashboard | undefined;
  busy: boolean;
}) {
  const unread = data && mergeUnread(data);
  const count = unread?.length;
  return (
    <section className="dashboard-unread" aria-labelledby="dashboard-unread" aria-busy={busy || undefined}>
      <SectionHeading {...(count && { count: { value: count, label: `${count} ${count === 1 ? "community" : "communities"}` } })}><h2 id="dashboard-unread">Unread</h2></SectionHeading>
      {unread === undefined ? <SkeletonList label="Loading unread" count={skeletonCount("dashboard-unread", undefined)} className="panel item-rows dashboard-rows">
        {(index) => <a aria-hidden="true" className="dashboard-row">
          <span className="community-mark"><Skeleton width={28} height={28} /></span>
          <span className="dashboard-row-body">
            <span className="item-title"><Skeleton shape="inline" width={index % 2 ? "48%" : "62%"} /></span>
            <span className="meta"><Skeleton shape="inline" width={index % 2 ? "40%" : "70%"} /></span>
          </span>
        </a>}
      </SkeletonList> : unread.length ? <ul className="panel item-rows dashboard-rows">
        {unread.map(({ community, announcements, chat }) => (
          <li key={community.communityId}>
            <Link className="dashboard-row" to={announcements ? "/c/$slug/chat/announcements" : "/c/$slug/chat"} params={{ slug: community.communitySlug }}>
              <span className="community-mark" data-theme={community.communityTheme}>
                <CommunityMark name={community.communityName} logo={communityLogo({ id: community.communityId, hasLogo: community.communityHasLogo, logoVersion: community.communityLogoVersion })} />
              </span>
              <span className="dashboard-row-body">
                <span className="item-title">{community.communityName}</span>
                <span className="meta">{[announcements && "Announcements", chat && "Community Chat"].filter(Boolean).join(" · ")}</span>
              </span>
              <ChevronIcon />
            </Link>
          </li>
        ))}
      </ul> : <p className="hint">You’re caught up.</p>}
    </section>
  );
}

export function CommunitiesDashboardPage({ accountId }: { accountId: string }) {
  const router = useRouter();
  const phone = usePhone();
  const [chosenView, setView] = useState<View>("agenda");
  const [load, setLoad] = useState<DashboardLoad>({ status: "loading" });
  const request = useRef<AbortController | undefined>(undefined);
  const refresh = useCallback(async (scope: "initial" | "refresh" | "retry" = "refresh") => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const pathname = router.latestLocation.pathname;
    const isCurrent = () => !controller.signal.aborted && request.current === controller && router.latestLocation.pathname === pathname;
    // A refresh keeps what is on screen; with nothing to show it falls back to a skeleton.
    setLoad(scope === "retry" ? { status: "retrying" } : keepData);

    async function invalidateSession() {
      controller.abort();
      setLoad({ status: "error" });
      await router.invalidate();
    }

    try {
      if (scope !== "initial") {
        const session = await api("/api/session", sessionSchema, { signal: controller.signal });
        if (!isCurrent()) return;
        if (session.id !== accountId) {
          await invalidateSession();
          return;
        }
      }
      const data = await api(dashboardPath, communitiesDashboardSchema, { signal: controller.signal, cache: "no-store" });
      if (!isCurrent()) return;
      rememberCount("your-week", undefined, mergeWeek(data).meetups.length);
      rememberCount("dashboard-unread", undefined, mergeUnread(data).length);
      setLoad({ status: "ready", data });
    } catch (error) {
      if (!isCurrent()) return;
      if (error instanceof ApiError && error.status === 401) {
        await invalidateSession();
      } else {
        setLoad((previous) => "data" in previous ? { status: "outdated", data: previous.data } : { status: "error" });
      }
    }
  }, [accountId, router]);

  useEffect(() => {
    let focused = document.hasFocus() && document.visibilityState === "visible";
    function onFocus() {
      if (focused || document.visibilityState !== "visible") return;
      focused = true;
      void refresh();
    }
    function onBlur() {
      focused = false;
    }
    function onVisibilityChange() {
      if (document.visibilityState === "visible") {
        if (document.hasFocus()) onFocus();
      } else {
        onBlur();
        request.current?.abort();
        setLoad({ status: "loading" });
      }
    }
    void refresh("initial");
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      request.current?.abort();
    };
  }, [refresh]);

  const holding = load.status === "loading";
  const data = loadedData(load);
  const refreshing = load.status === "refreshing";
  const view = chosenView === "unread" && !phone ? "agenda" : chosenView;
  return (
    <>
      <PageHeader title="Communities Dashboard" back={{ label: "Your Communities", link: <Link to="/communities" /> }}
        actions={[{ label: "Refresh", icon: "refresh", variant: "quiet", pending: holding || refreshing, onSelect: () => void refresh() }]}
        details={<div className="dashboard-lead">
          <h2 className="display" id="your-week">Your Week</h2>
          <p className="dashboard-summary">
            {data?.hasCommunities ? <WeekSummary data={data} /> : holding ? <Skeleton shape="inline" width="16em" /> : "What’s coming up and what’s new across your communities."}
          </p>
        </div>} />
      {holding && <SkeletonRegion label="Loading dashboard" />}
      {(load.status === "error" || load.status === "retrying") && <div className="panel">
        <div className="row">
          <InlineError>We couldn’t load your dashboard.</InlineError>
          <Button variant="secondary" pending={load.status === "retrying"} onClick={() => void refresh("retry")}>Try again</Button>
        </div>
      </div>}
      {load.status === "outdated" && <div className="row dashboard-outdated">
        <InlineError>We couldn’t refresh this page.</InlineError>
        <Button variant="quiet" onClick={() => void refresh()}>Try again</Button>
      </div>}
      {data && !data.hasCommunities && (
        <EmptyState title="No communities yet" action={<Button asChild variant="secondary"><Link to="/communities">Your Communities</Link></Button>}>
          Join or create a community to see its meetups and messages here.
        </EmptyState>
      )}
      {(holding || data?.hasCommunities) && <div className="dashboard-grid">
        <ViewSwitch view={view} data={data} phone={phone} onChange={setView} />
        {view !== "unread" && <section className="dashboard-week" aria-labelledby="your-week" aria-busy={refreshing || undefined} aria-hidden={holding || undefined}>
          {data ? <WeekAgenda data={data} replies={view === "needs-reply"} />
            : <AgendaSkeleton label="Loading your week" count={skeletonCount("your-week", undefined, dashboardMeetupLimit)} />}
        </section>}
        {view !== "needs-reply" || !phone ? <div aria-hidden={holding || undefined}><UnreadSection data={data} busy={refreshing} /></div> : null}
      </div>}
    </>
  );
}
