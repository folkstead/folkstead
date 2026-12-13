import { Module } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import { AUTH, DATABASE, MembershipGuard, SessionGuard } from "#platform/api";
import type { Database, SessionAuth } from "#platform/api";
import { AvailableToCallController } from "./available-to-call.controller.js";
import { AvailableToCallService } from "./available-to-call.service.js";
import { SuggestedTimesController } from "./suggested-times.controller.js";
import { SuggestedTimesService } from "./suggested-times.service.js";
import { UsualTimesController } from "./usual-times.controller.js";
import { UsualTimesService } from "./usual-times.service.js";

@Module({
  controllers: [UsualTimesController, SuggestedTimesController, AvailableToCallController],
  providers: [SessionGuard, MembershipGuard, UsualTimesService, SuggestedTimesService, AvailableToCallService],
})
export class UsualTimesModule {
  static register(db: Database, auth: SessionAuth): DynamicModule {
    return {
      module: UsualTimesModule,
      providers: [{ provide: DATABASE, useValue: db }, { provide: AUTH, useValue: auth }],
    };
  }
}
