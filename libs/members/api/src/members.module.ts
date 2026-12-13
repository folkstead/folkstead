import { Module } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import { AUTH, DATABASE, MembershipGuard, SessionGuard } from "#platform/api";
import type { Database, SessionAuth } from "#platform/api";
import { MembersController } from "./members.controller.js";
import { MembersService } from "./members.service.js";

@Module({
  controllers: [MembersController],
  providers: [SessionGuard, MembershipGuard, MembersService],
})
export class MembersModule {
  static register(db: Database, auth: SessionAuth): DynamicModule {
    return {
      module: MembersModule,
      providers: [{ provide: DATABASE, useValue: db }, { provide: AUTH, useValue: auth }],
    };
  }
}
