import { Module } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import type { Database, SessionAuth } from "#platform/api";
import { ConversationsController } from "./conversations.controller.js";
import { DiscussionPhotosController } from "./discussion-photos.controller.js";
import { AUTH, CommunityWakeupsModule, SessionGuard, MembershipGuard, DATABASE } from "#platform/api";
import { ConversationsService } from "./conversations.service.js";
import { DiscussionsShareable } from "./discussions-shareable.js";

@Module({
  controllers: [DiscussionPhotosController, ConversationsController],
  providers: [SessionGuard, MembershipGuard, ConversationsService, DiscussionsShareable],
  // Chat reads topics through DiscussionsShareable, as the app lists it in `chatShareablesFrom`.
  exports: [DiscussionsShareable],
})
export class ConversationsModule {
  // `photos` provides MESSAGE_PHOTOS: the photo store, which Chat implements and this module cannot import.
  static register(db: Database, auth: SessionAuth, photos: DynamicModule): DynamicModule {
    return {
      module: ConversationsModule,
      imports: [photos, CommunityWakeupsModule],
      providers: [{ provide: DATABASE, useValue: db }, { provide: AUTH, useValue: auth }],
    };
  }
}
