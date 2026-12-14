import type { Database } from "#platform/api";

export const QUICK_INVITE_ALERTS = Symbol("quick-invite-alerts");

export type QuickInviteEvent = {
  kind: "posted" | "interested" | "withdrawn" | "updated" | "cancelled";
  communityId: string;
  inviteId: string;
  actorId: string;
  now: Date;
};

export type QuickInviteAlerts = (
  tx: Parameters<Parameters<Database["transaction"]>[0]>[0],
  event: QuickInviteEvent,
) => void;
