import { useState } from "react";
import { Link } from "@tanstack/react-router";
import type { Community } from "@folkstead/contracts/community";
import { quickInviteChatSchema, quickInviteSchema } from "@folkstead/contracts/quick-invite";
import type { QuickInvite, QuickInviteChat } from "@folkstead/contracts/quick-invite";
import { Chip } from "@folkstead/ui/controls";
import { accessDenied, api } from "#platform/web";
import { formatMeetupStart, QuickInviteInterest, quickInviteLocation, quickInvitePath, useInviteTime } from "#meetups/web/shell";
import { MessageMemberAction } from "./direct-messages";


export function ChatQuickInviteCard({ card, community, navigate }: {
  card: QuickInviteChat;
  community: Community;
  navigate: ((url: string) => void) | undefined;
}) {
  const [saved, setSaved] = useState<{ source: QuickInviteChat; value: QuickInviteChat }>();
  const invite = saved?.source === card ? saved.value : card;
  const now = useInviteTime(invite.status === "active" ? [invite] : []);
  const heading = <span className="chat-card-kind">Quick invite</span>;
  if (invite.status === "cancelled" || invite.status === "unavailable") return <div className="chat-card">
    {heading}<p>{invite.status === "cancelled" ? "This invite was cancelled." : "This invite is unavailable."}</p>
  </div>;
  const ended = invite.status === "ended" || Date.parse(invite.startAt) <= now;
  const applied = (next: QuickInvite) => setSaved({ source: card, value: quickInviteChatSchema.parse(next) });
  return <div className="chat-card">
    {heading}
    <div className="row spread">
      <Link className="item-title" to="/c/$slug/meetups/quick-invites/$inviteId" params={{ slug: community.slug, inviteId: invite.id }}>{invite.title}</Link>
      <Chip>{ended ? "Ended" : invite.isOrganizer ? "Your invite" : invite.interestCount + " interested"}</Chip>
    </div>
    <p><time dateTime={invite.startAt}>{formatMeetupStart(invite.startAt)}</time></p>
    {!ended && <>
      <p>{quickInviteLocation(invite)}</p>
      <p className="meta">Organized by {invite.isOrganizer ? "you" : invite.organizer.displayName} · Closes at the start time</p>
      {!invite.isOrganizer && <QuickInviteInterest community={community} invite={invite} onChanged={applied}
        onStale={async () => {
          try {
            applied(await api(quickInvitePath(community.id, invite.id), quickInviteSchema));
          } catch (error) {
            if (accessDenied(error)) setSaved({ source: card, value: { status: "unavailable" } });
          }
        }}
        messageAction={(organizer) => <MessageMemberAction community={community} membershipId={organizer.id} navigate={navigate} label={"Message " + organizer.displayName} variant="secondary" />} />}
    </>}
  </div>;
}
