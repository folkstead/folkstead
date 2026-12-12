import { Module } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import { AUTH } from "../auth/auth.js";
import type { PlatformAuth } from "../auth/auth.js";
import { SessionGuard } from "../auth/session.guard.js";
import { APP_CONFIG } from "../config.js";
import type { AppConfig } from "../config.js";
import { DATABASE } from "../db/database.js";
import type { AppDatabase } from "../db/database.js";
import { ChatArrivalsController } from "./chat-arrivals.controller.js";
import { ChatDashboardController } from "./chat-dashboard.controller.js";
import { ChatUnreadTotalsController } from "./chat-unread-totals.controller.js";
import { ChatFeedWakeupsModule } from "./feed-changes.js";
import { ChatPhotoFiles } from "./chat-photo-files.js";
import { ChatPhotosService } from "./chat-photos.service.js";
import { ChatReportsController } from "./chat-reports.controller.js";
import { ChatReportsService } from "./chat-reports.service.js";
import { ChatController, ChatMentionSuggestionsController, ChatSearchController, ChatUnreadController } from "./chat.controller.js";
import { ChatService } from "./chat.service.js";

@Module({
  imports: [ChatFeedWakeupsModule],
  // The reports controller comes first so its fixed paths (reports/mine, reports/summary) win over the :feed routes.
  controllers: [ChatReportsController, ChatArrivalsController, ChatController, ChatSearchController, ChatUnreadController, ChatDashboardController, ChatUnreadTotalsController, ChatMentionSuggestionsController],
  providers: [SessionGuard, ChatService, ChatReportsService, ChatPhotoFiles, ChatPhotosService],
})
export class ChatModule {
  static register(db: AppDatabase, auth: PlatformAuth, config: AppConfig, meetups: DynamicModule, conversations: DynamicModule): DynamicModule {
    return {
      module: ChatModule,
      imports: [meetups, conversations],
      providers: [{ provide: DATABASE, useValue: db }, { provide: AUTH, useValue: auth }, { provide: APP_CONFIG, useValue: config }],
    };
  }
}
