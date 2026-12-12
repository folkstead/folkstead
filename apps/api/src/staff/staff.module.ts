import { Module } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import { AUTH } from "../auth/auth.js";
import type { PlatformAuth } from "../auth/auth.js";
import { SessionGuard } from "../auth/session.guard.js";
import { APP_CONFIG } from "../config.js";
import type { AppConfig } from "../config.js";
import { DATABASE } from "../db/database.js";
import type { AppDatabase } from "../db/database.js";
import { ChatPhotoFiles } from "../chat/chat-photo-files.js";
import { StaffController } from "./staff.controller.js";
import { StaffReportsService } from "./staff-reports.service.js";

@Module({ controllers: [StaffController], providers: [SessionGuard, StaffReportsService, ChatPhotoFiles] })
export class StaffModule {
  static register(db: AppDatabase, auth: PlatformAuth, config: AppConfig): DynamicModule {
    return {
      module: StaffModule,
      providers: [{ provide: DATABASE, useValue: db }, { provide: AUTH, useValue: auth }, { provide: APP_CONFIG, useValue: config }],
    };
  }
}
