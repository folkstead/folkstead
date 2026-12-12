import { Module } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import { AUTH, DATABASE, MembershipGuard, SessionGuard } from "#platform/api";
import type { Database, SessionAuth } from "#platform/api";
import { SuggestedTimesController } from "./suggested-times.controller.js";
import { SuggestedTimesService } from "./suggested-times.service.js";
import { UsualTimesController } from "./usual-times.controller.js";
import { UsualTimesService } from "./usual-times.service.js";

@Module({
  controllers: [UsualTimesController, SuggestedTimesController],
  providers: [SessionGuard, MembershipGuard, UsualTimesService, SuggestedTimesService],
})
export class UsualTimesModule {
  static register(db: Database, auth: SessionAuth): DynamicModule {
    return {
      module: UsualTimesModule,
      providers: [{ provide: DATABASE, useValue: db }, { provide: AUTH, useValue: auth }],
    };
  }
}
