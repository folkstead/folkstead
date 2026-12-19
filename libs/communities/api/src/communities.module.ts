import { Module } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import { AUTH, CommunityWakeupsModule, DATABASE, MembershipGuard, ScheduledPostsModule, SessionGuard } from "#platform/api";
import type { Database, SessionAuth } from "#platform/api";
import { quietAreaSources } from "./area-sources.js";
import { CommunityAreasService } from "./community-areas.service.js";
import { CommunityHelpController } from "./community-help.controller.js";
import { CommunityHelpService } from "./community-help.service.js";
import { CommunityPagesController } from "./community-pages.controller.js";
import { CommunityPagesService } from "./community-pages.service.js";
import { CommunitiesController } from "./communities.controller.js";
import { CommunitiesService, COMMUNITY_CREATED_HOOKS } from "./communities.service.js";
import type { CommunityCreatedHook } from "./communities.service.js";
import { LOGO_DIRECTORY, LogoService } from "./logo.service.js";

@Module({
  controllers: [CommunitiesController, CommunityHelpController, CommunityPagesController],
  providers: [SessionGuard, MembershipGuard, CommunitiesService, CommunityAreasService, CommunityHelpService, CommunityPagesService, LogoService],
  // Invitations show the joined community through the same service.
  exports: [CommunitiesService],
})
export class CommunitiesModule {
  /**
   * `logos` is the folder that holds logo files. The app reads logo uploads as raw bytes up to `logoMaxBytes`.
   * `areaSources` is the module that provides `AREA_SOURCES`; without one no area contributes to Home or unread totals.
   * `scheduled` is the app's one `ScheduledPostsModule`, whose timer is re-armed when a feature switch is saved.
   */
  static register(
    db: Database, auth: SessionAuth, logos: string, areaSources: DynamicModule = quietAreaSources(), scheduled: DynamicModule = ScheduledPostsModule.register(db),
    onCreated: readonly CommunityCreatedHook[] = [],
  ): DynamicModule {
    return {
      module: CommunitiesModule,
      imports: [areaSources, scheduled, CommunityWakeupsModule],
      providers: [
        { provide: DATABASE, useValue: db },
        { provide: AUTH, useValue: auth },
        { provide: LOGO_DIRECTORY, useValue: logos },
        { provide: COMMUNITY_CREATED_HOOKS, useValue: onCreated },
      ],
    };
  }
}
