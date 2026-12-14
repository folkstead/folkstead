import type { Database } from "#platform/api";

export const MEETUP_ALERTS = Symbol("meetup-alerts");

export type MeetupAlert = {
  communityId: string;
  id: string;
  actorId: string;
  now: Date;
} & (
  | { kind: "proposed" }
  | { kind: "ballot" }
  | { kind: "confirmed" }
  | { kind: "updated" | "cancelled"; previousProposalRevision: number }
  | { kind: "reply"; answerChanged: boolean }
);

export type MeetupAlerts = (tx: Parameters<Parameters<Database["transaction"]>[0]>[0], alert: MeetupAlert) => void;
