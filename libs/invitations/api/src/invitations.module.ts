import { Module } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import { APP_CONFIG, AUTH, CommunityWakeupsModule, DATABASE, MAIL, memberExtensions, MembershipGuard, quietAutomaticPosts, SessionGuard } from "#platform/api";
import type { Database, MailService, SessionAuth } from "#platform/api";
import { InvitationsController } from "./invitations.controller.js";
import { InvitationsService } from "./invitations.service.js";

interface InvitationsConfig {
  origin: string;
}

@Module({
  controllers: [InvitationsController],
  providers: [SessionGuard, MembershipGuard, InvitationsService],
  exports: [InvitationsService],
})
export class InvitationsModule {
  /**
   * `communities` is the registered Communities module, whose service shows the community a member just joined. `members` binds
   * what features do when a member joins, and `posts` provides `AUTOMATIC_POSTS` for the join notice; by default neither does anything.
   */
  static register(
    db: Database, auth: SessionAuth, config: InvitationsConfig, mail: MailService, communities: DynamicModule,
    members: DynamicModule = memberExtensions(), posts: DynamicModule = quietAutomaticPosts(),
  ): DynamicModule {
    return {
      module: InvitationsModule,
      imports: [communities, members, posts, CommunityWakeupsModule],
      providers: [{ provide: DATABASE, useValue: db }, { provide: AUTH, useValue: auth }, { provide: APP_CONFIG, useValue: config }, { provide: MAIL, useValue: mail }],
    };
  }
}
