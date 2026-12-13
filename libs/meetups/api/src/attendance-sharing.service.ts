import { Inject, Injectable } from "@nestjs/common";
import type { AttendanceSharing, UpdateAttendanceSharing } from "#meetups/contracts";
import { DATABASE, MembershipGuard } from "#platform/api";
import type { Database } from "#platform/api";
import { attendanceShown } from "./attendance-sharing.js";
import { MEETUP_CHAT } from "./meetup-chat.js";
import type { MeetupChat } from "./meetup-chat.js";
import { stale } from "./meetups.service.js";
import { meetupAttendanceSharing } from "./schema.js";

/** A member's own "Show my name on Meetups I'm attending" setting in one community. */
@Injectable()
export class AttendanceSharingService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(MembershipGuard) private readonly memberships: MembershipGuard,
    @Inject(MEETUP_CHAT) private readonly chat: MeetupChat,
  ) {}

  get(accountId: string, communityId: string): AttendanceSharing {
    return this.db.transaction((tx) => {
      const { membership: actor } = this.memberships.require(accountId, communityId);
      return { shown: attendanceShown(tx, communityId, actor.id) };
    });
  }

  /** Applies to every reply, saved ones included, because attendance is read through the setting. Live Chat notices follow it too. */
  update(accountId: string, communityId: string, input: UpdateAttendanceSharing): AttendanceSharing {
    const changed = this.db.transaction((tx) => {
      const { membership: actor } = this.memberships.require(accountId, communityId);
      if (attendanceShown(tx, communityId, actor.id) !== input.expectedShown) throw stale();
      tx.insert(meetupAttendanceSharing).values({ communityId, memberId: actor.id, shown: input.shown })
        .onConflictDoUpdate({ target: [meetupAttendanceSharing.communityId, meetupAttendanceSharing.memberId], set: { shown: input.shown } }).run();
      return this.chat.attendanceSharingChanged(tx, communityId, actor.id, input.shown, new Date());
    }, { behavior: "immediate" });
    if (changed) this.chat.wake(communityId);
    return { shown: input.shown };
  }
}
