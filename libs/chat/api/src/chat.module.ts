import { Module } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import type { Database, SessionAuth } from "#platform/api";
import { ChatArrivalsController } from "./chat-arrivals.controller.js";
import { ChatAreaSource } from "./chat-area-source.js";
import { ChatArrivalsModule, REACTION_PUSH } from "#messaging/api";
import type { ReactionPush } from "#messaging/api";
import { ChatFeedWakeupsModule } from "./feed-changes.js";
import { ChatPhotoFiles } from "./chat-photo-files.js";
import { ChatPhotoPlaces } from "./chat-photo-places.js";
import { ChatPostsModule } from "./chat-posts.js";
import { ChatPhotosService } from "./chat-photos.service.js";
import { ChatReportsController } from "./chat-reports.controller.js";
import { ChatReportsService } from "./chat-reports.service.js";
import { DirectMessageReportsController } from "./direct-message-reports.controller.js";
import { DirectMessageReportsService } from "./direct-message-reports.service.js";
import { ChatController, ChatMentionSuggestionsController, ChatSearchController, ChatUnreadController } from "./chat.controller.js";
import { APP_CONFIG, AUTH, CommunityWakeupsModule, SessionGuard, DATABASE, memberExtensions, MembershipGuard, ScheduledPostsModule } from "#platform/api";
import { ChatService } from "./chat.service.js";
import { DailyTips, DailyTipsController } from "./daily-tips.js";
import { DailyRoundup, DailyRoundupSettingsController } from "./daily-roundup.js";
import { CHAT_POST_PUSH } from "./chat-push.js";
import type { ChatPostPush } from "./chat-push.js";

interface ChatConfig {
  databasePath: string;
  staffEmails: readonly string[];
}

@Module({
  imports: [ChatFeedWakeupsModule, ChatArrivalsModule, CommunityWakeupsModule],
  // The reports controller comes first so its fixed paths (reports/mine, reports/summary) win over the :feed routes.
  controllers: [DailyTipsController, DailyRoundupSettingsController, ChatReportsController, ChatArrivalsController, ChatController, ChatSearchController, ChatUnreadController, ChatMentionSuggestionsController,
    DirectMessageReportsController],
  providers: [SessionGuard, MembershipGuard, DailyTips, DailyRoundup, ChatService, ChatAreaSource, ChatReportsService, ChatPhotoFiles, ChatPhotosService, ChatPhotoPlaces, DirectMessageReportsService],
  // Core reads Chat's Home data and unread counts through this.
  exports: [ChatAreaSource],
})
export class ChatModule {
  static register(db: Database, auth: SessionAuth, config: ChatConfig, shareables: DynamicModule,
    scheduled = ScheduledPostsModule.register(db, ChatPostsModule.register()), members = memberExtensions(),
    push: { post?: ChatPostPush; reaction?: ReactionPush } = {}): DynamicModule {
    // `shareables` provides CHAT_SHAREABLES, the things a message can carry: the app's list, or `quietChatShareables()` for none.
    return {
      module: ChatModule,
      imports: [shareables, scheduled, members],
      providers: [
        { provide: DATABASE, useValue: db }, { provide: AUTH, useValue: auth }, { provide: APP_CONFIG, useValue: config },
        { provide: CHAT_POST_PUSH, useValue: push.post ?? (() => undefined) },
        { provide: REACTION_PUSH, useValue: push.reaction ?? (() => undefined) },
      ],
    };
  }
}
