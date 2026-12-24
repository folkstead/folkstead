import { meetupRsvp } from "#meetups/api";

/** Reply columns available to the history import migrations. */
export const preNameSharingRsvpColumns = {
  communityId: meetupRsvp.communityId, meetupId: meetupRsvp.meetupId, memberId: meetupRsvp.memberId,
  proposalRevision: meetupRsvp.proposalRevision, answer: meetupRsvp.answer, participationMode: meetupRsvp.participationMode,
  declineReason: meetupRsvp.declineReason, version: meetupRsvp.version, chatNoticeDueAt: meetupRsvp.chatNoticeDueAt,
};
