import { Module } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import { AUTH } from "../auth/auth.js";
import type { PlatformAuth } from "../auth/auth.js";
import { SessionGuard } from "../auth/session.guard.js";
import { MembershipGuard } from "../communities/membership.guard.js";
import { DATABASE } from "../db/database.js";
import type { AppDatabase } from "../db/database.js";
import { ChatFeedWakeupsModule } from "../chat/feed-changes.js";
import { MeetupBallotsController } from "./meetup-ballots.controller.js";
import { MeetupBallotsService } from "./meetup-ballots.service.js";
import { MeetupsController } from "./meetups.controller.js";
import { MeetupDashboardController } from "./meetup-dashboard.controller.js";
import { MeetupsService } from "./meetups.service.js";

@Module({
  imports: [ChatFeedWakeupsModule],
  controllers: [MeetupsController, MeetupBallotsController, MeetupDashboardController],
  providers: [SessionGuard, MembershipGuard, MeetupsService, MeetupBallotsService],
  exports: [MeetupsService],
})
export class MeetupsModule {
  static register(db: AppDatabase, auth: PlatformAuth): DynamicModule {
    return {
      module: MeetupsModule,
      providers: [{ provide: DATABASE, useValue: db }, { provide: AUTH, useValue: auth }],
    };
  }
}
