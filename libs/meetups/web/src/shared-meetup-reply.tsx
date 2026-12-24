import { useCallback, useEffect, useId, useState, useSyncExternalStore } from "react";
import type { Community } from "@folkstead/contracts/community";
import { hasFeature } from "@folkstead/contracts/features";
import type { SharedMeetup, SharedMeetupViewer } from "@folkstead/contracts/meetup";
import { offersName } from "./reply-naming";
import { ReplyControl } from "./reply-control";
import type { ReplyMeetup } from "./reply-control";
import "./shared-meetup-reply.css";

// Several messages can share one Meetup. Keep their controls independent and their requests serialized.
const pendingReplies = new Map<string, string>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Only the information the card needs when a direct read finds replies closed. */
export type SharedMeetupReplyClosure = Pick<SharedMeetupViewer, "ownAnswer" | "proposalRevision"> & { version: number };

export function SharedMeetupReply({ meetup, viewer, community, onRefresh, onClosed, onUnavailable }: {
  meetup: SharedMeetup;
  viewer: SharedMeetupViewer;
  community: Community;
  onRefresh: () => void;
  onClosed: (closure: SharedMeetupReplyClosure) => void;
  onUnavailable: () => void;
}) {
  const owner = useId();
  const key = community.id + ":" + meetup.id;
  const held = useSyncExternalStore(subscribe, () => {
    const pending = pendingReplies.get(key);
    return pending !== undefined && pending !== owner;
  });
  const onBusy = useCallback((busy: boolean) => {
    const pending = pendingReplies.get(key);
    if (busy && pending === undefined) pendingReplies.set(key, owner);
    else if (!busy && pending === owner) pendingReplies.delete(key);
    else return;
    for (const listener of listeners) listener();
  }, [key, owner]);
  useEffect(() => () => onBusy(false), [onBusy]);
  const [read, setRead] = useState<ReplyMeetup & { version: number }>();
  const detail = read && read.proposalRevision >= viewer.proposalRevision &&
    (read.proposalRevision > viewer.proposalRevision || read.ownRsvp.version >= viewer.replyVersion) ? read : undefined;
  // A title or confirmation can advance the Meetup version without changing the proposal or reply.
  // Keep private details for those same revisions, using the latest Meetup facts and eligibility.
  const latestFacts = detail && detail.version >= meetup.version ? detail : { ...meetup, canRsvp: viewer.canRsvp };
  return <ReplyControl community={community} held={held} onBusy={onBusy}
    offersName={offersName(community, viewer)} meetup={{
    id: detail?.id ?? meetup.id, mode: latestFacts.mode, proposalRevision: detail?.proposalRevision ?? viewer.proposalRevision,
    canRsvp: latestFacts.canRsvp,
    ownRsvp: detail?.ownRsvp ?? { answer: viewer.ownAnswer, version: viewer.replyVersion, participationMode: null, declineReason: null },
    ownAttendanceShown: detail?.ownAttendanceShown ?? false,
  }} namesOn={!!detail && hasFeature(community, "attendee-names")}
    compact={{ title: meetup.title, othersGoing: Math.max(0, viewer.going - Number(viewer.ownAnswer === "yes")) }}
    onRead={({ id, mode, version, proposalRevision, ownRsvp, canRsvp, ownAttendanceShown }) => {
      if (canRsvp) setRead({ id, mode, version, proposalRevision, ownRsvp, canRsvp, ownAttendanceShown });
      else onClosed({ version, proposalRevision, ownAnswer: ownRsvp.answer });
      onRefresh();
    }}
    onDenied={() => { onUnavailable(); onRefresh(); return Promise.resolve(); }} />;
}
