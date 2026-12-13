import { Module } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import type { Database, SessionAuth } from "#platform/api";
import type { AppConfig } from "../config.js";
import { ChatPhotoFiles } from "#chat/api";
import { StaffCommunitiesController } from "./staff-communities.controller.js";
import { StaffCommunitiesService } from "./staff-communities.service.js";
import { StaffController } from "./staff.controller.js";
import { APP_CONFIG, AUTH, SessionGuard, DATABASE } from "#platform/api";
import { StaffReportsService } from "./staff-reports.service.js";

@Module({ controllers: [StaffController, StaffCommunitiesController], providers: [SessionGuard, StaffReportsService, StaffCommunitiesService, ChatPhotoFiles] })
export class StaffModule {
  static register(db: Database, auth: SessionAuth, config: AppConfig): DynamicModule {
    return {
      module: StaffModule,
      providers: [{ provide: DATABASE, useValue: db }, { provide: AUTH, useValue: auth }, { provide: APP_CONFIG, useValue: config }],
    };
  }
}
