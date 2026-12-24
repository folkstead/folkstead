import { useLayoutEffect, useRef, useState } from "react";
import type { ComponentProps, ReactNode } from "react";
import type { ChatMeetupCard } from "@folkstead/contracts/chat";
import type { Community } from "@folkstead/contracts/community";
import type { MeetupShareDraft } from "@folkstead/contracts/meetup";
import { Button, InlineError, Skeleton, SkeletonRegion } from "@folkstead/ui/controls";
import { compactNameHint, MeetupStatusChip, offersName, sharedMeetupReply, useSharedMeetupReplyOpen } from "#meetups/web/shell";
import type { SharedMeetupReplyClosure } from "#meetups/web/shell";
import { formatNearStart, localZone, NearTime, ReplyChip, useLoad } from "#platform/web";
import { clientLink } from "./chat-links";

type CardProps = { slug: string; navigate: ((url: string) => void) | undefined; id?: string | undefined };
type CardSurface = Pick<ComponentProps<"div">, "ref" | "onFocus" | "onBlur">;

export function ChatMeetupPreview({ meetup, slug, navigate, id, children, surface }: CardProps & {
  meetup: MeetupShareDraft;
  children?: ReactNode;
  surface?: CardSurface;
}) {
  const timeZone = localZone();
  const start = new Date(meetup.startAt);
  const month = new Intl.DateTimeFormat(undefined, { timeZone, month: "short" }).format(start);
  const day = new Intl.DateTimeFormat(undefined, { timeZone, day: "numeric" }).format(start);
  return <div className="chat-card chat-meetup-card" id={id} {...surface}>
    <div className="chat-meetup-head">
      <div className="calendar-tile" aria-hidden="true"><span className="calendar-tile-month">{month}</span><span className="calendar-tile-day">{day}</span></div>
      <div className="chat-meetup-facts">
        <div className="row"><span className="chat-card-kind">Meetup</span><MeetupStatusChip meetup={meetup} /></div>
        <a className="item-title" href={`/c/${encodeURIComponent(slug)}/meetups/${encodeURIComponent(meetup.id)}`} onClick={clientLink(navigate)}>{meetup.title}</a>
        <p className="meta"><NearTime at={meetup.startAt} format={formatNearStart} /></p>
      </div>
    </div>
    {children}
  </div>;
}

export function ChatMessageMeetup({ meetup, community, navigate, onRefresh }: {
  meetup: ChatMeetupCard;
  community: Community;
  navigate: CardProps["navigate"];
  onRefresh: () => void;
}) {
  const [denied, setDenied] = useState<ChatMeetupCard>();
  const [closed, setClosed] = useState<SharedMeetupReplyClosure & { meetupId: string }>();
  const root = useRef<HTMLDivElement>(null);
  const focused = useRef<HTMLElement>();
  const available = meetup.available && denied !== meetup;
  const viewer = meetup.available ? meetup.viewerReply : undefined;
  const replyOpen = useSharedMeetupReplyOpen(available ? meetup : undefined);
  const directClosure = meetup.available && closed?.meetupId === meetup.id && closed.version >= meetup.version &&
    closed.proposalRevision >= (viewer?.proposalRevision ?? 0) ? closed : undefined;
  const canReply = replyOpen && !directClosure && !!viewer?.canRsvp;
  useLayoutEffect(() => {
    if (focused.current && !focused.current.isConnected && document.activeElement === document.body) {
      focused.current = undefined;
      (root.current?.querySelector("a") ?? root.current)?.focus({ preventScroll: true });
    }
  }, [available, canReply]);
  const surface: CardSurface = {
    ref: root,
    onFocus: ({ target }) => { if (target instanceof HTMLElement) focused.current = target; },
    onBlur: ({ target, relatedTarget, currentTarget }) => {
      if (target.isConnected && !currentTarget.contains(relatedTarget)) focused.current = undefined;
    },
  };
  if (!available) return <div className="chat-card" ref={root} tabIndex={-1}>
    <span className="chat-card-kind">Meetup</span><p className="hint chat-gone">This meetup is no longer available.</p>
  </div>;
  const state = directClosure ? directClosure.ownAnswer : viewer?.ownAnswer ?? (replyOpen && viewer?.viewerIsOrganizer ? "organizing" : undefined);
  return <ChatMeetupPreview meetup={meetup} slug={community.slug} navigate={navigate} surface={surface}>
      {canReply && viewer ? <CardReply meetup={meetup} viewer={viewer} community={community} onRefresh={onRefresh}
        onClosed={(closure) => setClosed({ ...closure, meetupId: meetup.id })} onUnavailable={() => setDenied(meetup)} />
        : state && <div className="chat-meetup-closed"><ReplyChip state={state} /></div>}
  </ChatMeetupPreview>;
}

/**
 * An unseen copy of the unanswered control with its name line, under whatever the card shows. It keeps one height while
 * the control downloads and after a reply, however the line wraps. Its words are drawn by CSS, so none are read or found.
 */
function NameHintRoom() {
  return <div className="chat-meetup-reply-room" aria-hidden="true">
    <div className="reply-question"><p data-words="Can you make it?" /><span className="meta" data-words={compactNameHint} /></div>
    <span className="chat-meetup-reply-skeleton" />
  </div>;
}

function CardReply(props: ComponentProps<ReturnType<typeof sharedMeetupReply.loaded>>) {
  const arrived = sharedMeetupReply.peek();
  const { state, reloading, reload } = useLoad(() => sharedMeetupReply.load(), { key: "shared-meetup-reply", enabled: !arrived });
  const Control = arrived ?? (state.status === "ready" ? state.data : undefined);
  const retry = useRef<HTMLButtonElement>(null);
  const focusWhenReady = useRef(false);
  const slot = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (Control && focusWhenReady.current && document.activeElement === document.body) slot.current?.querySelector("button")?.focus({ preventScroll: true });
  }, [Control]);
  return <div className="chat-meetup-reply" ref={slot} data-no-message-hold>
    {offersName(props.community, props.viewer) && <NameHintRoom />}
    <div className="chat-meetup-reply-content">
      {Control ? <Control {...props} /> : state.status === "error" ? <>
        <InlineError>We couldn’t load the reply controls.</InlineError>
        <Button ref={retry} variant="secondary" pending={reloading} onClick={() => { focusWhenReady.current = document.activeElement === retry.current; reload(); }}>Try again</Button>
      </> : <SkeletonRegion label="Loading reply controls"><Skeleton className="chat-meetup-reply-skeleton" /></SkeletonRegion>}
    </div>
  </div>;
}
