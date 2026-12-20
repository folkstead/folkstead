import type { meetup } from "./schema.js";

export function canReplyToMeetup(row: Pick<typeof meetup.$inferSelect, "organizerId" | "seriesId" | "status" | "startAt">, memberId: string, now: Date) {
  return (row.organizerId !== memberId || row.seriesId !== null) && row.status !== "cancelled" && row.startAt > now;
}
