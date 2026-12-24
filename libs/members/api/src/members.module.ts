import { Module } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import { quietMessagePhotos } from "#messaging/api";
import { APP_CONFIG, AUTH, DATABASE, MembershipGuard, memberExtensions, SessionGuard } from "#platform/api";
import type { Database, SessionAuth } from "#platform/api";
import { AccountDetailsController, AccountDetailsService } from "./account-details.js";
import { AccountPhotoController, AccountPhotoService } from "./account-photo.js";
import { MembersController } from "./members.controller.js";
import { MemberRemindersService } from "./member-reminders.service.js";
import { MembersService } from "./members.service.js";
import { ProfilePhotoService } from "./profile-photo.service.js";

interface MembersConfig {
  databasePath: string;
}

@Module({
  controllers: [MembersController, AccountDetailsController, AccountPhotoController],
  providers: [SessionGuard, MembershipGuard, MembersService, ProfilePhotoService, MemberRemindersService, AccountDetailsService, AccountPhotoService],
})
export class MembersModule {
  /** `extensions` binds what features add to members (badges, blocks, lifecycle); by default none do. */
  static register(db: Database, auth: SessionAuth, config: MembersConfig, extensions: DynamicModule = memberExtensions(),
    messagePhotos: DynamicModule = quietMessagePhotos()): DynamicModule {
    return {
      module: MembersModule,
      imports: [extensions, messagePhotos],
      providers: [{ provide: DATABASE, useValue: db }, { provide: AUTH, useValue: auth }, { provide: APP_CONFIG, useValue: config }],
    };
  }
}
