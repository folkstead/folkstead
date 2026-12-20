import type { MeetupSummary, SharedMeetup } from "@folkstead/contracts/meetup";
import { Chip } from "@folkstead/ui/controls";
import { useNow } from "#platform/web";

export function useSharedMeetupReplyOpen(meetup: SharedMeetup | undefined): boolean {
  const now = useNow();
  return !!meetup && meetup.status !== "cancelled" && Date.parse(meetup.startAt) > now;
}

export function meetupCompleted(meetup: StatusSource, now = Date.now()) {
  return meetup.status === "confirmed" && Date.parse(meetup.startAt) + meetup.durationMinutes * 60_000 <= now;
}

export type StatusSource = Pick<MeetupSummary, "startAt" | "durationMinutes" | "status">;

export function meetupStatusLabel(meetup: StatusSource) {
  return meetup.status === "cancelled" ? "Cancelled"
    : meetup.status === "confirmed" ? meetupCompleted(meetup) ? "Completed" : "Confirmed"
    : Date.parse(meetup.startAt) <= Date.now() ? "Unconfirmed" : "Proposed";
}

export function MeetupStatusChip({ meetup }: { meetup: StatusSource }) {
  const status = meetupStatusLabel(meetup);
  const tone = status === "Confirmed" ? "success" : status === "Cancelled" ? "danger" : undefined;
  return <Chip tone={tone}>{status}</Chip>;
}
