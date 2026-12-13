import { Module } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import type { Database, SessionAuth } from "#platform/api";
import { ChatFeedWakeupsModule } from "../chat/feed-changes.js";
import { DirectMessageReportsService } from "./direct-message-reports.service.js";
import { DirectMessagesController } from "./direct-messages.controller.js";
import { APP_CONFIG, AUTH, SessionGuard, DATABASE } from "#platform/api";
import { DirectMessageWakeups, DirectMessagesService } from "./direct-messages.service.js";

// Community-local 1:1 messages. They have their own tables and routes, so no shared-feed query can reach them.
interface DirectMessagesConfig {
  staffEmails: readonly string[];
}

@Module({
  imports: [ChatFeedWakeupsModule],
  controllers: [DirectMessagesController],
  providers: [SessionGuard, DirectMessageWakeups, DirectMessagesService, DirectMessageReportsService],
})
export class DirectMessagesModule {
  static register(db: Database, auth: SessionAuth, config: DirectMessagesConfig): DynamicModule {
    return {
      module: DirectMessagesModule,
      providers: [{ provide: DATABASE, useValue: db }, { provide: AUTH, useValue: auth }, { provide: APP_CONFIG, useValue: config }],
    };
  }
}
