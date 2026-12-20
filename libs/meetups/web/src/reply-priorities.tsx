import { Link } from "@tanstack/react-router";
import { useCallback, useContext, useEffect, useId, useRef, useState } from "react";
import type { RefObject } from "react";
import type { Community } from "@folkstead/contracts/community";
import { meetupDetailSchema } from "@folkstead/contracts/meetup";
import type { MeetupDetail, MeetupReplyPriority } from "@folkstead/contracts/meetup";
import { Button, Chip, InlineError, Skeleton, SkeletonRegion } from "@folkstead/ui/controls";
import { accessDenied, AgendaPreview, api, ReplyChip } from "#platform/web";
import type { MeetupPriorities } from "./home-cards";
import { HomeReplyVisitContext } from "./home-reply-visit";
import type { HomeReplyVisit } from "./home-reply-visit";
import { NeedsReplyFeature } from "./needs-reply-feature";
import { newTimeLabel } from "./meetup-time";
import { meetupPath } from "./resource";

function newerReply(incoming: { proposalRevision?: number | undefined; ownRsvp?: { version: number } | undefined }, shown: MeetupDetail) {
  return (incoming.proposalRevision ?? 0) > shown.proposalRevision ||
    (incoming.proposalRevision === shown.proposalRevision && (incoming.ownRsvp?.version ?? 0) > shown.ownRsvp.version);
}

export function useReplyPriorities({ community, data, onChanged, onDenied, onReplyStarted, focusFallback, count, held: locked = false }: {
  community: Community;
  data: Pick<MeetupPriorities, "needsReply" | "changeNotices"> | undefined;
  onChanged: () => void;
  onDenied: () => void;
  onReplyStarted?: (() => void) | undefined;
  focusFallback: RefObject<HTMLElement>;
  count?: number | undefined;
  held?: boolean;
}) {
  const params = { slug: community.slug };
  const replyHeading = useId();
  const [held, setHeld] = useState<MeetupReplyPriority>();
  const visit = useContext(HomeReplyVisitContext);
  const [restoring, setRestoring] = useState(() => !!visit?.current);
  const restoringRef = useRef(restoring);
  restoringRef.current = restoring;
  const [read, setRead] = useState<HomeReplyVisit | undefined>(() => visit?.current);
  const [retryCount, setRetryCount] = useState(0);
  const [failedRead, setFailedRead] = useState<{ id: string; version: number }>();
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(() => new Set(visit?.excluded));
  const section = useRef<HTMLElement>(null);
  const entries = (data?.needsReply ?? []).filter(({ id }) => !excluded.has(id));
  const fresh = read && entries.find(({ id }) => id === read.entry.id || id === read.detail.id);
  const notice = read && data?.changeNotices.find(({ meetupId }) => meetupId === read.detail.id);
  const closed = notice?.change.kind === "cancelled" && notice.version >= (read?.detail.version ?? 0);
  const awaitingDetails = notice && notice.version > (read?.detail.version ?? 0) && !fresh;
  const readFailed = failedRead?.id === notice?.meetupId && failedRead?.version === notice?.version && !!awaitingDetails;
  const pinned = read?.pinned && !closed && !awaitingDetails ? read : undefined;
  const waitingForRetained = !!data && (restoring || (!!awaitingDetails && !readFailed)) && !closed && !held;
  const featured = data && !waitingForRetained ? held ?? pinned?.entry ?? entries[0] : undefined;
  const saved = read && featured?.id === read.entry.id && !closed && (!fresh || !newerReply(fresh, read.detail))
    ? read.detail : undefined;
  const featuredChange = count === undefined ? undefined : data?.changeNotices.find(({ meetupId }) =>
    meetupId === (saved?.id ?? featured?.id));
  const currentFeature = useRef(featured);
  currentFeature.current = featured;
  const started = useRef(onReplyStarted);
  started.current = onReplyStarted;
  const setBusy = useCallback((busy: boolean) => {
    if (busy) started.current?.();
    setHeld(busy ? currentFeature.current : undefined);
  }, []);
  const currentRead = useRef(read);
  currentRead.current = read;
  const denied = useRef(onDenied);
  denied.current = onDenied;
  const forget = useCallback((...ids: string[]) => {
    if (document.activeElement === document.body || section.current?.contains(document.activeElement)) {
      focusFallback.current?.focus({ preventScroll: true });
    }
    if (visit) {
      visit.current = undefined;
      ids.forEach((id) => visit.excluded.add(id));
    }
    setExcluded((previous) => new Set([...previous, ...ids]));
    setRead(undefined);
    setHeld(undefined);
    setRestoring(false);
    setFailedRead(undefined);
  }, [focusFallback, visit]);
  const retainedId = read?.pinned ? read.detail.id : undefined;
  useEffect(() => {
    if (!data || !retainedId || held) return;
    const snapshot = currentRead.current;
    if (!snapshot) return;
    if (closed) {
      forget(snapshot.entry.id, retainedId);
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    void api(meetupPath(community.id, retainedId), meetupDetailSchema, { signal, cache: "no-store" }).then((detail) => {
      if (signal.aborted || currentRead.current !== snapshot) return;
      if (!detail.canRsvp) {
        forget(snapshot.entry.id, retainedId);
        return;
      }
      if (!newerReply(snapshot.detail, detail) && detail.version >= snapshot.detail.version) {
        const current = { ...snapshot, detail };
        if (visit) visit.current = current;
        setRead(current);
      }
      setRestoring(false);
      setFailedRead(undefined);
    }, (error: unknown) => {
      if (signal.aborted || currentRead.current !== snapshot) return;
      if (accessDenied(error)) {
        forget(snapshot.entry.id, retainedId);
        denied.current();
      } else if (restoringRef.current) {
        if (visit) visit.current = undefined;
        setRead(undefined);
        setRestoring(false);
      } else if (count !== undefined && awaitingDetails && notice) {
        setFailedRead({ id: retainedId, version: notice.version });
      }
    });
    return () => controller.abort();
  }, [awaitingDetails, closed, community.id, count, data, forget, held, notice, retainedId, retryCount, visit]);
  const otherReplies = entries.filter(({ id }) =>
    id !== featured?.id && id !== saved?.id && !(featured?.id === read?.entry.id && id === fresh?.id));
  const shownIds = featured ? [featured.id, saved?.id, fresh?.id, ...otherReplies.map(({ id }) => id)] : [];
  const content = <>
    {readFailed && <div className="row">
      <InlineError>We couldn’t refresh your reply.</InlineError>
      <Button variant="secondary" onClick={() => {
        focusFallback.current?.focus({ preventScroll: true });
        setFailedRead(undefined);
        setRetryCount((previous) => previous + 1);
      }}>Try again</Button>
    </div>}
    {waitingForRetained && <SkeletonRegion className="panel featured-surface stack-tight" label="Refreshing reply">
      <p aria-hidden="true"><Skeleton shape="inline" width="60%" /></p>
      <p aria-hidden="true"><Skeleton shape="inline" width="12rem" /></p>
    </SkeletonRegion>}
    {featured && <section ref={section} aria-labelledby={replyHeading} className="stack-tight">
      <NeedsReplyFeature key={featured.id} community={community} entry={fresh && featured.id === read?.entry.id ? fresh : featured}
        headingId={replyHeading} count={count} saved={saved} held={locked} holdUnread={count !== undefined}
        newTime={featuredChange?.change.kind === "updated" && featuredChange.change.fields.includes("start")}
        needsReplyAgain={featuredChange?.needsReply === true && !saved?.ownRsvp.answer} onBusy={setBusy} onDenied={() => {
          forget(featured.id, saved?.id ?? featured.id);
          onDenied();
        }} onClosed={() => focusFallback.current?.focus({ preventScroll: true })} onRead={(detail) => {
          if (!detail.canRsvp) forget(featured.id, detail.id);
          else {
            const current = { entry: featured, detail, pinned: !!pinned || detail.ownRsvp.answer !== null || detail.id !== featured.id };
            if (visit && current.pinned) visit.current = current;
            setRead(current);
          }
          onChanged();
        }} />
      {otherReplies.length > 0 && <AgendaPreview label="More meetups that need your reply" rows={otherReplies.map((entry) => {
        const notice = count === undefined ? undefined : data?.changeNotices.find(({ meetupId }) => meetupId === entry.id);
        const newTime = notice?.change.kind === "updated" && notice.change.fields.includes("start");
        return {
          ...entry, link: <Link to="/c/$slug/meetups/$meetupId" params={{ ...params, meetupId: entry.id }} />,
          detail: [entry.location, newTime && newTimeLabel].filter(Boolean).join(" · "),
          chip: notice?.needsReply ? <Chip tone="accent">Reply again</Chip> : <ReplyChip state="needed" />,
        };
      })} />}
    </section>}
  </>;
  return { content, showing: !!featured || waitingForRetained, shownIds };
}
