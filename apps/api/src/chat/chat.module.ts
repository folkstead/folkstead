import { Module } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import { AUTH } from "../auth/auth.js";
import type { PlatformAuth } from "../auth/auth.js";
import { SessionGuard } from "../auth/session.guard.js";
import { DATABASE } from "../db/database.js";
import type { AppDatabase } from "../db/database.js";
import { ChatDashboardController } from "./chat-dashboard.controller.js";
import { ChatFeedWakeupsModule } from "./feed-changes.js";
import { ChatController, ChatSearchController, ChatUnreadController } from "./chat.controller.js";
import { ChatService } from "./chat.service.js";

@Module({
  imports: [ChatFeedWakeupsModule],
  controllers: [ChatController, ChatSearchController, ChatUnreadController, ChatDashboardController],
  providers: [SessionGuard, ChatService],
})
export class ChatModule {
  static register(db: AppDatabase, auth: PlatformAuth, meetups: DynamicModule, conversations: DynamicModule): DynamicModule {
    return { module: ChatModule, imports: [meetups, conversations], providers: [{ provide: DATABASE, useValue: db }, { provide: AUTH, useValue: auth }] };
  }
}
