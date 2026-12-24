import { Module } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import { AUTH, DATABASE, MembershipGuard, memberExtensions, ScheduledPostsModule, SessionGuard } from "#platform/api";
import type { Database, SessionAuth } from "#platform/api";
import { CelebrationPosts } from "./celebration-posts.js";
import { ProfileCelebrationChangesModule } from "./profile-celebrations.js";
import { ProfileDatesController } from "./profile-dates.controller.js";
import { ProfileDatesService } from "./profile-dates.service.js";
import { ProfileDefaultsService } from "./profile-defaults.js";

@Module({
  imports: [ProfileCelebrationChangesModule],
  controllers: [ProfileDatesController],
  providers: [SessionGuard, MembershipGuard, ProfileDatesService, ProfileDefaultsService, CelebrationPosts],
  exports: [CelebrationPosts],
})
export class ProfileDatesModule {
  /**
   * `extensions` binds what features add to members (badges, blocks, lifecycle); by default none do. `scheduled` is the app's one
   * `ScheduledPostsModule`, which also brings `AUTOMATIC_POSTS` for celebrations; by default nothing posts.
   */
  static register(db: Database, auth: SessionAuth, extensions: DynamicModule = memberExtensions(), scheduled: DynamicModule = ScheduledPostsModule.register(db)): DynamicModule {
    return {
      module: ProfileDatesModule,
      imports: [extensions, scheduled],
      providers: [{ provide: DATABASE, useValue: db }, { provide: AUTH, useValue: auth }],
    };
  }
}
