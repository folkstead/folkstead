import { Module } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import { AUTH, DATABASE, MembershipGuard, memberExtensions, SessionGuard } from "#platform/api";
import type { Database, SessionAuth } from "#platform/api";
import { ProfileCelebrationChangesModule } from "./profile-celebrations.js";
import { ProfileDatesController } from "./profile-dates.controller.js";
import { ProfileDatesService } from "./profile-dates.service.js";

@Module({
  imports: [ProfileCelebrationChangesModule],
  controllers: [ProfileDatesController],
  providers: [SessionGuard, MembershipGuard, ProfileDatesService],
})
export class ProfileDatesModule {
  /** `extensions` binds what features add to members (badges, blocks, lifecycle); by default none do. */
  static register(db: Database, auth: SessionAuth, extensions: DynamicModule = memberExtensions()): DynamicModule {
    return {
      module: ProfileDatesModule,
      imports: [extensions],
      providers: [{ provide: DATABASE, useValue: db }, { provide: AUTH, useValue: auth }],
    };
  }
}
