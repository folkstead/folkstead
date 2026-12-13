import { Module } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import { APP_CONFIG, AUTH, DATABASE, MembershipGuard, SessionGuard } from "#platform/api";
import type { Database, SessionAuth } from "#platform/api";
import { MembersController } from "./members.controller.js";
import { MembersService } from "./members.service.js";
import { ProfilePhotoService } from "./profile-photo.service.js";

interface MembersConfig {
  databasePath: string;
}

@Module({
  controllers: [MembersController],
  providers: [SessionGuard, MembershipGuard, MembersService, ProfilePhotoService],
})
export class MembersModule {
  static register(db: Database, auth: SessionAuth, config: MembersConfig): DynamicModule {
    return {
      module: MembersModule,
      providers: [{ provide: DATABASE, useValue: db }, { provide: AUTH, useValue: auth }, { provide: APP_CONFIG, useValue: config }],
    };
  }
}
