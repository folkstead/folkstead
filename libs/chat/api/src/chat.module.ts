import { Module } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import type { Database, SessionAuth } from "#platform/api";
import { ChatArrivalsController } from "./chat-arrivals.controller.js";
import { ChatDashboardController } from "./chat-dashboard.controller.js";
import { ChatAreaSource } from "./chat-area-source.js";
import { ChatArrivalsModule } from "#messaging/api";
import { ChatFeedWakeupsModule } from "./feed-changes.js";
import { ChatPhotoFiles } from "./chat-photo-files.js";
import { ChatPhotoPlaces } from "./chat-photo-places.js";
import { ChatPhotosService } from "./chat-photos.service.js";
import { DirectMessagePhotosController, DiscussionPhotosController } from "./message-photos.controller.js";
import { ChatReportsController } from "./chat-reports.controller.js";
import { ChatReportsService } from "./chat-reports.service.js";
import { DirectMessageReportsController } from "./direct-message-reports.controller.js";
import { DirectMessageReportsService } from "./direct-message-reports.service.js";
import { ChatController, ChatMentionSuggestionsController, ChatSearchController, ChatUnreadController } from "./chat.controller.js";
import { APP_CONFIG, AUTH, SessionGuard, DATABASE } from "#platform/api";
import { ChatService } from "./chat.service.js";

interface ChatConfig {
  databasePath: string;
  staffEmails: readonly string[];
}

@Module({
  imports: [ChatFeedWakeupsModule, ChatArrivalsModule],
  // The reports controller comes first so its fixed paths (reports/mine, reports/summary) win over the :feed routes.
  controllers: [ChatReportsController, ChatArrivalsController, ChatController, ChatSearchController, ChatUnreadController, ChatDashboardController, ChatMentionSuggestionsController,
    DirectMessageReportsController, DirectMessagePhotosController, DiscussionPhotosController],
  providers: [SessionGuard, ChatService, ChatAreaSource, ChatReportsService, ChatPhotoFiles, ChatPhotosService, ChatPhotoPlaces, DirectMessageReportsService],
  // Core reads Chat's Home data and unread counts through this.
  exports: [ChatAreaSource],
})
export class ChatModule {
  static register(
    db: Database, auth: SessionAuth, config: ChatConfig, meetups: DynamicModule, conversations: DynamicModule, directMessages: DynamicModule,
    shareables: DynamicModule,
  ): DynamicModule {
    // `conversations` still serves the photo routes for topics and replies; `shareables` provides CHAT_SHAREABLES, the things a message can carry.
    return {
      module: ChatModule,
      imports: [meetups, conversations, directMessages, shareables],
      providers: [{ provide: DATABASE, useValue: db }, { provide: AUTH, useValue: auth }, { provide: APP_CONFIG, useValue: config }],
    };
  }
}
