import { Module } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import type { Database, SessionAuth } from "#platform/api";
import { ChatArrivalsModule, REACTION_PUSH } from "#messaging/api";
import type { ReactionPush } from "#messaging/api";
import { DirectMessagesController } from "./direct-messages.controller.js";
import { AUTH, SessionGuard, DATABASE, memberExtensions } from "#platform/api";
import { DirectMessageWakeups, DirectMessagesService } from "./direct-messages.service.js";
import { DIRECT_MESSAGE_PUSH } from "./direct-message-push.js";
import type { DirectMessagePush } from "./direct-message-push.js";

// Community-local 1:1 messages. They have their own tables and routes, so no shared-feed query can reach them.
// Reporting a direct message is part of Chat's reports, which read the reported message with `directParticipant`.
@Module({
  imports: [ChatArrivalsModule],
  controllers: [DirectMessagesController],
  providers: [SessionGuard, DirectMessageWakeups, DirectMessagesService],
})
export class DirectMessagesModule {
  // `photos` provides MESSAGE_PHOTOS: the photo store, which Chat implements and this module does not import.
  static register(
    db: Database, auth: SessionAuth, photos: DynamicModule, push: DirectMessagePush = () => undefined,
    reactionPush: ReactionPush = () => undefined, members: DynamicModule = memberExtensions(),
  ): DynamicModule {
    return {
      module: DirectMessagesModule,
      imports: [photos, members],
      providers: [{ provide: DATABASE, useValue: db }, { provide: AUTH, useValue: auth },
        { provide: DIRECT_MESSAGE_PUSH, useValue: push }, { provide: REACTION_PUSH, useValue: reactionPush }],
    };
  }
}
