import { Module } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import type { Database, SessionAuth } from "#platform/api";
import { ActivityIdeasController } from "./activity-ideas.controller.js";
import { ActivityIdeasService } from "./activity-ideas.service.js";
import { AttendanceSharingController } from "./attendance-sharing.controller.js";
import { AttendanceSharingService } from "./attendance-sharing.service.js";
import { MeetupBallotsController } from "./meetup-ballots.controller.js";
import { MeetupBallotsService } from "./meetup-ballots.service.js";
import { MeetupsController } from "./meetups.controller.js";
import { AUTH, CommunityWakeupsModule, SessionGuard, MembershipGuard, DATABASE, ScheduledPostsModule } from "#platform/api";
import { ATTENDANCE_NOTICE_DELAY_MS, AttendanceNotices, defaultAttendanceNoticeDelayMs } from "./attendance-notices.js";
import { MeetupsActivity } from "./meetups-activity.js";
import { MeetupsAreaSource } from "./meetups-area-source.js";
import { MeetupsService } from "./meetups.service.js";
import { QuickInvitesController } from "./quick-invites.controller.js";
import { QuickInviteShareable, QuickInvitesService } from "./quick-invites.service.js";
import { QUICK_INVITE_ALERTS } from "./quick-invite-alerts.js";
import type { QuickInviteAlerts } from "./quick-invite-alerts.js";
import { quietMessagePhotos } from "#messaging/api";
import { MeetupPhotosController } from "./meetup-photos.controller.js";
import { MeetupPhotosService } from "./meetup-photos.service.js";
import { MeetupPhotosShareable } from "./meetup-photos-shareable.js";
import { MEETUP_ALERTS } from "./meetup-alerts.js";
import type { MeetupAlerts } from "./meetup-alerts.js";
import { MeetupsShareable } from "./meetups-shareable.js";
import { MeetupSeriesRefill } from "./meetup-series-dates.js";

@Module({
  controllers: [MeetupPhotosController, QuickInvitesController, ActivityIdeasController, AttendanceSharingController, MeetupsController, MeetupBallotsController],
  providers: [
    MeetupPhotosService, MeetupPhotosShareable, QuickInvitesService, QuickInviteShareable, SessionGuard, MembershipGuard,
    ActivityIdeasService, MeetupsService, MeetupBallotsService, AttendanceSharingService, AttendanceNotices, MeetupsActivity, MeetupsAreaSource,
    MeetupsShareable, MeetupSeriesRefill,
  ],
  // Core reads Meetups' Home data through MeetupsAreaSource; Chat shares a Meetup through MeetupsShareable.
  exports: [MeetupPhotosShareable, QuickInviteShareable, MeetupsService, MeetupsAreaSource, MeetupsShareable, AttendanceNotices],
})
export class MeetupsModule {
  /**
   * `meetupChat` is the module that provides `MEETUP_CHAT`; Community Chat implements it, and the app wires it in. `members` is the
   * member extensions module (`memberExtensions(...)`), which Private feedback asks who the organizer may see. `scheduled` is the
   * app's one `ScheduledPostsModule`, which also brings `AUTOMATIC_POSTS` for attendance notices; by default nothing posts.
   */
  static register(
    db: Database, auth: SessionAuth, meetupChat: DynamicModule, members: DynamicModule, scheduled: DynamicModule = ScheduledPostsModule.register(db),
    attendanceNoticeDelayMs = defaultAttendanceNoticeDelayMs, quickInviteAlerts: QuickInviteAlerts = () => undefined,
    photos: DynamicModule = quietMessagePhotos(),
    meetupAlerts: MeetupAlerts = () => undefined,
  ): DynamicModule {
    return {
      module: MeetupsModule,
      imports: [meetupChat, members, scheduled, photos, CommunityWakeupsModule],
      providers: [{ provide: QUICK_INVITE_ALERTS, useValue: quickInviteAlerts }, { provide: MEETUP_ALERTS, useValue: meetupAlerts },
        { provide: DATABASE, useValue: db }, { provide: AUTH, useValue: auth }, { provide: ATTENDANCE_NOTICE_DELAY_MS, useValue: attendanceNoticeDelayMs }],
    };
  }
}
