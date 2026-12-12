import { Module } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import { AUTH } from "../auth/auth.js";
import type { PlatformAuth } from "../auth/auth.js";
import { SessionGuard } from "../auth/session.guard.js";
import { APP_CONFIG } from "../config.js";
import type { AppConfig } from "../config.js";
import { ChatFeedWakeupsModule } from "../chat/feed-changes.js";
import { DATABASE } from "../db/database.js";
import type { AppDatabase } from "../db/database.js";
import { DirectMessageReportsService } from "./direct-message-reports.service.js";
import { DirectMessagesController } from "./direct-messages.controller.js";
import { DirectMessageWakeups, DirectMessagesService } from "./direct-messages.service.js";

// Community-local 1:1 messages. They have their own tables and routes, so no shared-feed query can reach them.
@Module({
  imports: [ChatFeedWakeupsModule],
  controllers: [DirectMessagesController],
  providers: [SessionGuard, DirectMessageWakeups, DirectMessagesService, DirectMessageReportsService],
})
export class DirectMessagesModule {
  static register(db: AppDatabase, auth: PlatformAuth, config: AppConfig): DynamicModule {
    return {
      module: DirectMessagesModule,
      providers: [{ provide: DATABASE, useValue: db }, { provide: AUTH, useValue: auth }, { provide: APP_CONFIG, useValue: config }],
    };
  }
}
