import { Module } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import type { Database, SessionAuth } from "#platform/api";
import { AttendanceSharingController } from "./attendance-sharing.controller.js";
import { AttendanceSharingService } from "./attendance-sharing.service.js";
import { MeetupBallotsController } from "./meetup-ballots.controller.js";
import { MeetupBallotsService } from "./meetup-ballots.service.js";
import { MeetupsController } from "./meetups.controller.js";
import { MeetupDashboardController } from "./meetup-dashboard.controller.js";
import { AUTH, SessionGuard, MembershipGuard, DATABASE } from "#platform/api";
import { MeetupsAreaSource } from "./meetups-area-source.js";
import { MeetupsService } from "./meetups.service.js";

@Module({
  controllers: [AttendanceSharingController, MeetupsController, MeetupBallotsController, MeetupDashboardController],
  providers: [SessionGuard, MembershipGuard, MeetupsService, MeetupBallotsService, AttendanceSharingService, MeetupsAreaSource],
  // Core reads Meetups' Home data through MeetupsAreaSource.
  exports: [MeetupsService, MeetupsAreaSource],
})
export class MeetupsModule {
  /** `meetupChat` is the module that provides `MEETUP_CHAT`; Community Chat implements it, and the app wires it in. */
  static register(db: Database, auth: SessionAuth, meetupChat: DynamicModule): DynamicModule {
    return {
      module: MeetupsModule,
      imports: [meetupChat],
      providers: [{ provide: DATABASE, useValue: db }, { provide: AUTH, useValue: auth }],
    };
  }
}
