import { Link, useRouter } from "@tanstack/react-router";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { accountChangedCode } from "@folkstead/contracts/account";
import { communitiesSchema } from "@folkstead/contracts/community";
import type { Community } from "@folkstead/contracts/community";
import { communitiesDashboardSchema, dashboardMeetupLimit } from "#communities/contracts";
import type { CommunitiesDashboard, DashboardMeetup } from "#communities/contracts";
import { Button, ChevronIcon, EmptyState, InlineError, PageHeader, SectionHeading, Skeleton, SkeletonList, SkeletonRegion, UnreadCount } from "@folkstead/ui/controls";
import { usePhone } from "@folkstead/ui/media-query";
import { Agenda, AgendaSkeleton, api, ApiError, useOnDemand, CommunityMark, communityLogo, launchSlug, rememberCount, rememberedCommunityId, sessionSchema, skeletonCount } from "#platform/web";
import { useDashboardReplies } from "./dashboard-replies";
import type { DashboardControl } from "./dashboard-replies";
import { mergeUnread, mergeWeek, weekTotals } from "./your-week";
import { agendaRow, weekCounts, WeekSummary } from "./week-parts";

/**
 * `refreshing` keeps the last data on screen while a newer copy loads; a skeleton shows only when there is none.
 * `outdated` is a failed refresh: the data stays on screen, with a way to try again.
 */
type DashboardLoad = { status: "loading" | "error" | "retrying" }
  | { status: "ready" | "refreshing" | "outdated"; data: CommunitiesDashboard };

function loadedData(load: DashboardLoad): CommunitiesDashboard | undefined {
  return "data" in load ? load.data : undefined;
}

function keepData(load: DashboardLoad): DashboardLoad {
  return "data" in load ? { ...load, status: "refreshing" } : { status: "loading" };
}
const dashboardPath = "/api/me/communities/dashboard";

type View = "agenda" | "needs-reply" | "unread";

/** The segmented switch, with the server's totals. Unread has its own column on wider screens, so it is a view only on phones. */
function ViewSwitch({ view, data, phone, onChange }: { view: View; data: CommunitiesDashboard | undefined; phone: boolean; onChange: (view: View) => void }) {
  const needsReply = data ? weekTotals(data).needsReply : 0;
  const unread = data ? mergeUnread(data).length : 0;
  const options: { value: View; label: string; count: number; one: string; many: string }[] = [
    { value: "agenda", label: "Agenda", count: 0, one: "", many: "" },
    { value: "needs-reply", label: "Needs reply", count: needsReply, one: "proposal", many: "proposals" },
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

function WeekAgenda({ data, replies, listed, actions }: {
  data: CommunitiesDashboard;
  replies: boolean;
  /** The server's page size excludes answers kept for this visit. */
  listed: number;
  actions: (row: DashboardMeetup, agenda?: boolean) => React.ReactNode;
}) {
  if (replies) {
    const total = weekTotals(data).needsReply;
    if (data.needsReply.length === 0) return <EmptyState title="No proposals need your reply" headingLevel={3} />;
    return <>
      <Agenda rows={data.needsReply.map((meetup) => ({
        ...agendaRow({ meetup, needsReply: !meetup.ownAnswer }),
        id: meetup.communityId + ":" + meetup.id,
        actions: actions(meetup),
      }))} />
      {total > listed && <p className="hint dashboard-cut">Showing the next {listed} of {total}. More appear as you reply.</p>}
    </>;
  }
  const { meetups, cut } = mergeWeek(data);
  if (meetups.length === 0) return <EmptyState title="No upcoming meetups" headingLevel={3}>Meetups from all your communities show here.</EmptyState>;
  return <>
    <Agenda rows={meetups.map((entry) => {
      const row = agendaRow(entry);
      const chipAction = !entry.needsReply && entry.meetup.reply?.canRsvp && (actions(entry.meetup, true) ?? row.chip);
      return chipAction ? { ...row, chip: undefined, chipAction } : row;
    })} />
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

export function CommunitiesDashboardPage({ accountId, storageKey, reply }: { accountId: string; storageKey: string; reply: DashboardControl | undefined }) {
  const { hide, recheck, rows, actions, agendaMessage } = useDashboardReplies();
  const router = useRouter();
  const phone = usePhone();
  const [chosenView, setView] = useState<View>("agenda");
  const [load, setLoad] = useState<DashboardLoad>({ status: "loading" });
  const [hasReturnSlot, setHasReturnSlot] = useState(false);
  const [lastCommunity, setLastCommunity] = useState<Community>();
  const returnLink = useRef<HTMLAnchorElement>(null);
  const clearReturn = useCallback(() => {
    if (returnLink.current && document.activeElement === returnLink.current) {
      document.querySelector<HTMLElement>("main h1")?.focus({ preventScroll: true });
    }
    setLastCommunity(undefined);
  }, []);
  const restoreViewFocus = useRef(false);
  const agendaNotice = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (agendaMessage) agendaNotice.current?.focus();
  }, [agendaMessage]);
  useLayoutEffect(() => {
    if (!restoreViewFocus.current || load.status !== "ready") return;
    restoreViewFocus.current = false;
    if (document.activeElement === document.body) {
      document.querySelector<HTMLElement>(".dashboard-views [aria-pressed=true]")?.focus({ preventScroll: true });
    }
  }, [load]);
  const request = useRef<AbortController | undefined>(undefined);
  const refresh = useCallback(async (scope: "initial" | "refresh" | "retry" = "refresh") => {
    if (document.visibilityState === "hidden") return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const pathname = router.latestLocation.pathname;
    const isCurrent = () => !controller.signal.aborted && request.current === controller && router.latestLocation.pathname === pathname;
    // A refresh keeps what is on screen; with nothing to show it falls back to a skeleton.
    setLoad(scope === "retry" ? { status: "retrying" } : keepData);

    async function invalidateSession() {
      controller.abort();
      clearReturn();
      hide(true);
      setLoad({ status: "error" });
      await router.invalidate();
    }

    let checkingReplies = false;
    try {
      if (scope !== "initial") {
        const session = await api("/api/session", sessionSchema, { signal: controller.signal });
        if (!isCurrent()) return;
        if (session.id !== accountId) {
          await invalidateSession();
          return;
        }
      }
      const options = { signal: controller.signal, cache: "no-store" } as const;
      if (rememberedCommunityId(storageKey) !== undefined) {
        setHasReturnSlot(true);
        // The optional return link has its own read so it can't hold up the agenda.
        void api("/api/me/communities", communitiesSchema, options).then((active) => {
          if (!isCurrent()) return;
          const slug = launchSlug(storageKey, active);
          const entry = active.find((community) => community.slug === slug);
          if (entry) setLastCommunity(entry);
          else clearReturn();
        }, () => {
          if (isCurrent()) clearReturn();
        });
      } else {
        clearReturn();
      }
      const data = await api(dashboardPath, communitiesDashboardSchema, options);
      if (!isCurrent()) return;
      checkingReplies = true;
      const reconcile = await recheck(controller.signal);
      if (!isCurrent()) return;
      data.needsReply = reconcile(data.needsReply);
      restoreViewFocus.current ||= !!document.activeElement?.closest(".agenda-rows > li");
      rememberCount("your-week", undefined, mergeWeek(data).meetups.length);
      rememberCount("dashboard-unread", undefined, mergeUnread(data).length);
      setLoad({ status: "ready", data });
    } catch (error) {
      if (!isCurrent()) return;
      if (error instanceof ApiError && error.code === accountChangedCode) {
        // The account guard is already reloading this tab.
        clearReturn();
        hide(true);
        setLoad({ status: "loading" });
      } else if (error instanceof ApiError && error.status === 401) {
        await invalidateSession();
      } else if (checkingReplies) {
        // Do not keep a partially authorized set of rows if any of the private reads failed.
        hide();
        setLoad({ status: "error" });
      } else {
        setLoad((previous) => "data" in previous ? { ...previous, status: "outdated" } : { status: "error" });
      }
    }
  }, [accountId, storageKey, router, hide, recheck, clearReturn]);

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
        onFocus();
      } else {
        onBlur();
        restoreViewFocus.current = false;
        request.current?.abort();
        hide();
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
  }, [refresh, hide]);

  const holding = load.status === "loading";
  const data = loadedData(load);
  const refreshing = load.status === "refreshing";
  const view = chosenView === "unread" && !phone ? "agenda" : chosenView;
  const Control = useOnDemand(view !== "unread" && data ? reply : undefined, data);
  const agenda = data && view === "needs-reply"
    ? { ...data, needsReply: rows(data.needsReply), needsReplyTotal: weekTotals(data).needsReply }
    : data;
  async function denied() {
    restoreViewFocus.current = !!document.activeElement?.closest(".agenda-rows > li");
    hide();
    setLoad({ status: "loading" });
    await refresh();
  }
  return (
    <>
      <PageHeader title="Your Week" back={{ label: "Your Communities", link: <Link to="/communities" /> }}
        actions={[{ label: "Refresh", icon: "refresh", variant: "quiet", pending: holding || refreshing, onSelect: () => void refresh() }]}
        details={<><p className="week-summary dashboard-summary">
          {data?.hasCommunities ? <WeekSummary counts={weekCounts(data)} /> : holding ? <Skeleton shape="inline" width="16em" /> : "What’s coming up and what’s new across your communities."}
        </p>
        {hasReturnSlot && <div className="dashboard-return">
          {lastCommunity && <Button asChild variant="quiet">
            <Link ref={returnLink} to="/c/$slug/home" params={{ slug: lastCommunity.slug }} state={{ returningToCommunity: true }}>
              <span>Back to {lastCommunity.name}</span>
            </Link>
          </Button>}
        </div>}</>} />
      {agendaMessage && <p className="hint" role="status" tabIndex={-1} ref={agendaNotice}>{agendaMessage}</p>}
      {holding && <SkeletonRegion label="Loading Your Week" />}
      {(load.status === "error" || load.status === "retrying") && <div className="panel">
        <div className="row">
          <InlineError>We couldn’t load Your Week.</InlineError>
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
        {view !== "unread" && <section className="dashboard-week" aria-label="Your Week" aria-busy={refreshing || undefined} aria-hidden={holding || undefined}>
          {data && agenda ? <WeekAgenda data={agenda} replies={view === "needs-reply"} listed={data.needsReply.length}
            actions={(row, agenda) => actions(row, Control, load.status !== "ready", () => void refresh(), denied, agenda)} />
            : <AgendaSkeleton label="Loading your week" count={skeletonCount("your-week", undefined, dashboardMeetupLimit)} />}
        </section>}
        {view !== "needs-reply" || !phone ? <div aria-hidden={holding || undefined}><UnreadSection data={data} busy={refreshing} /></div> : null}
      </div>}
    </>
  );
}
