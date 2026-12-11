import { Module } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import { AUTH } from "../auth/auth.js";
import type { PlatformAuth } from "../auth/auth.js";
import { SessionGuard } from "../auth/session.guard.js";
import { MembershipGuard } from "../communities/membership.guard.js";
import { DATABASE } from "../db/database.js";
import type { AppDatabase } from "../db/database.js";
import { ConversationsController } from "./conversations.controller.js";
import { ConversationsService } from "./conversations.service.js";

@Module({
  controllers: [ConversationsController],
  providers: [SessionGuard, MembershipGuard, ConversationsService],
  exports: [ConversationsService],
})
export class ConversationsModule {
  static register(db: AppDatabase, auth: PlatformAuth): DynamicModule {
    return {
      module: ConversationsModule,
      providers: [{ provide: DATABASE, useValue: db }, { provide: AUTH, useValue: auth }],
    };
  }
}
