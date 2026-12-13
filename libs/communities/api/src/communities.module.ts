import { Module } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import { AUTH, DATABASE, MembershipGuard, SessionGuard } from "#platform/api";
import type { Database, SessionAuth } from "#platform/api";
import { CommunitiesController } from "./communities.controller.js";
import { CommunitiesService } from "./communities.service.js";
import { LOGO_DIRECTORY, LogoService } from "./logo.service.js";

@Module({
  controllers: [CommunitiesController],
  providers: [SessionGuard, MembershipGuard, CommunitiesService, LogoService],
  // Invitations show the joined community through the same service.
  exports: [CommunitiesService],
})
export class CommunitiesModule {
  /** `logos` is the folder that holds logo files. The app reads logo uploads as raw bytes up to `logoMaxBytes`. */
  static register(db: Database, auth: SessionAuth, logos: string): DynamicModule {
    return {
      module: CommunitiesModule,
      providers: [{ provide: DATABASE, useValue: db }, { provide: AUTH, useValue: auth }, { provide: LOGO_DIRECTORY, useValue: logos }],
    };
  }
}
