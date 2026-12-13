import { Module } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import type { Database, SessionAuth } from "#platform/api";
import { ChatArrivalsModule } from "#messaging/api";
import { DirectMessagesController } from "./direct-messages.controller.js";
import { AUTH, SessionGuard, DATABASE } from "#platform/api";
import { DirectMessageWakeups, DirectMessagesService } from "./direct-messages.service.js";

// Community-local 1:1 messages. They have their own tables and routes, so no shared-feed query can reach them.
// Reporting a direct message is part of Chat's reports, which read the conversation through DirectMessagesService.
@Module({
  imports: [ChatArrivalsModule],
  controllers: [DirectMessagesController],
  providers: [SessionGuard, DirectMessageWakeups, DirectMessagesService],
  exports: [DirectMessagesService],
})
export class DirectMessagesModule {
  // `photos` provides MESSAGE_PHOTOS: Chat's photo store, which this module cannot import.
  static register(db: Database, auth: SessionAuth, photos: DynamicModule): DynamicModule {
    return {
      module: DirectMessagesModule,
      imports: [photos],
      providers: [{ provide: DATABASE, useValue: db }, { provide: AUTH, useValue: auth }],
    };
  }
}
