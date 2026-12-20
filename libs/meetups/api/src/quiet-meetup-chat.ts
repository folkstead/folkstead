import type { DynamicModule } from "@nestjs/common";
import { MEETUP_CHAT } from "./meetup-chat.js";
import type { MeetupChat } from "./meetup-chat.js";

const quiet: MeetupChat = {
  quickInvitePosted: () => false,
  quickInviteChanged: () => false,
  meetupChanged: () => false,
  meetupRepliesChanged: () => false,
  roundupChanged: () => false,
  meetupPhotoChanged: () => false,
  attendanceSharingChanged: () => false,
  quickInvitesPostedAt: () => new Map(),
  attendancePostedAt: () => new Map(),
  wake: () => undefined,
};

class QuietMeetupChat {}

/**
 * For specs that serve Meetups without Community Chat: it records nothing and wakes nobody. What Chat does with a
 * Meetup change is tested in apps/api, on the whole app.
 */
export function quietMeetupChat(): DynamicModule {
  return { module: QuietMeetupChat, providers: [{ provide: MEETUP_CHAT, useValue: quiet }], exports: [MEETUP_CHAT] };
}
