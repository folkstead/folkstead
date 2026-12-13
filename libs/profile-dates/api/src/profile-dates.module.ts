import { Module } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import { AUTH, DATABASE, MembershipGuard, SessionGuard } from "#platform/api";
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
  static register(db: Database, auth: SessionAuth): DynamicModule {
    return {
      module: ProfileDatesModule,
      providers: [{ provide: DATABASE, useValue: db }, { provide: AUTH, useValue: auth }],
    };
  }
}
