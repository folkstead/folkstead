import { Module } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import { AUTH } from "../auth/auth.js";
import type { PlatformAuth } from "../auth/auth.js";
import { SessionGuard } from "../auth/session.guard.js";
import { MembershipGuard } from "../communities/membership.guard.js";
import { DATABASE } from "../db/database.js";
import type { AppDatabase } from "../db/database.js";
import { AttendanceNotices, ATTENDANCE_NOTICE_DELAY_MS, defaultAttendanceNoticeDelayMs } from "../chat/attendance-notices.js";
import { ChatFeedWakeupsModule } from "../chat/feed-changes.js";
import { ScheduledPostsModule } from "../chat/scheduled-posts.js";
import { MeetupBallotsController } from "./meetup-ballots.controller.js";
import { MeetupBallotsService } from "./meetup-ballots.service.js";
import { MeetupsController } from "./meetups.controller.js";
import { MeetupDashboardController } from "./meetup-dashboard.controller.js";
import { MeetupsService } from "./meetups.service.js";

@Module({
  imports: [ChatFeedWakeupsModule],
  controllers: [MeetupsController, MeetupBallotsController, MeetupDashboardController],
  // The attendance publisher lives with the RSVP flow that feeds it and the Chat module that serves its notices.
  providers: [SessionGuard, MembershipGuard, MeetupsService, MeetupBallotsService, AttendanceNotices],
  exports: [MeetupsService, AttendanceNotices],
})
export class MeetupsModule {
  static register(db: AppDatabase, auth: PlatformAuth, attendanceNoticeDelayMs = defaultAttendanceNoticeDelayMs): DynamicModule {
    return {
      module: MeetupsModule,
      imports: [ScheduledPostsModule.register(db)],
      providers: [
        { provide: DATABASE, useValue: db }, { provide: AUTH, useValue: auth },
        { provide: ATTENDANCE_NOTICE_DELAY_MS, useValue: attendanceNoticeDelayMs },
      ],
    };
  }
}
