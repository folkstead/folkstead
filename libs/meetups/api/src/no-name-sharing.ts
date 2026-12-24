import type { MeetupNameSharing } from "#contracts/meetup";
import { featureEnabled } from "#platform/api";
import type { Database, MemberVisibility } from "#platform/api";

/*
 * A member may show their community name to the organizer alone on one No. Owners and admins have no way in.
 * The choice lives on the reply row, so it ends with that Meetup date, proposal revision and member.
 */

type Reader = Pick<Database, "select">;
type Community = Parameters<typeof featureEnabled>[0];
interface Organized { communityId: string; organizerId: string }

/** New sharing needs Attendee Names on, another person as organizer, and neither member blocking the other. */
export function canShareName(db: Reader, visibility: MemberVisibility, community: Community, row: Organized, memberId: string) {
  if (memberId === row.organizerId || !featureEnabled(community, "attendee-names")) return false;
  return visibility.visibleIds(db, { communityId: row.communityId, viewerId: memberId, subjectIds: [row.organizerId] }).has(row.organizerId);
}

/** What the viewer is told about their own choice. The organizer has none to make. */
export function nameSharingFor(
  db: Reader, visibility: MemberVisibility, community: Community, row: Organized, memberId: string, organizerName: string | null,
  reply: { answer: string | null; nameShareOffered: boolean; nameSharedWith: string | null } | undefined,
): MeetupNameSharing | undefined {
  if (memberId === row.organizerId) return undefined;
  const available = canShareName(db, visibility, community, row, memberId);
  const declined = reply?.answer === "no";
  const shared = declined && reply.nameSharedWith === row.organizerId;
  return {
    organizerId: row.organizerId, organizerName, available, shared,
    needsNewReply: declined && available && !shared && !reply.nameShareOffered,
  };
}

/** The names members volunteered with their No, for the organizer alone. `replies` are active members' current replies. */
export function volunteeredNames(
  db: Reader, visibility: MemberVisibility, community: Community,
  row: Organized & { status: string; startAt: Date }, viewerId: string, now: Date,
  replies: readonly { memberId: string; displayName: string; answer: string | null; nameSharedWith: string | null }[],
): string[] | undefined {
  if (viewerId !== row.organizerId || !featureEnabled(community, "attendee-names")
    || row.status === "cancelled" || row.startAt <= now) return undefined;
  const chosen = replies.filter(({ memberId, answer, nameSharedWith }) =>
    memberId !== viewerId && answer === "no" && nameSharedWith === viewerId);
  const visible = visibility.visibleIds(db, { communityId: row.communityId, viewerId, subjectIds: chosen.map(({ memberId }) => memberId) });
  return chosen.filter(({ memberId }) => visible.has(memberId)).map(({ displayName }) => displayName);
}
