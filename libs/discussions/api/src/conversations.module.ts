import { Module } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import type { Database, SessionAuth } from "#platform/api";
import { ConversationsController } from "./conversations.controller.js";
import { AUTH, SessionGuard, MembershipGuard, DATABASE } from "#platform/api";
import { ConversationsService } from "./conversations.service.js";

@Module({
  controllers: [ConversationsController],
  providers: [SessionGuard, MembershipGuard, ConversationsService],
  exports: [ConversationsService],
})
export class ConversationsModule {
  static register(db: Database, auth: SessionAuth): DynamicModule {
    return {
      module: ConversationsModule,
      providers: [{ provide: DATABASE, useValue: db }, { provide: AUTH, useValue: auth }],
    };
  }
}
