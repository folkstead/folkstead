import { Body, Controller, Delete, Get, Head, HttpCode, Inject, Param, Patch, Post, Put, Query, Req, Res, UseGuards } from "@nestjs/common";
import type { OnModuleDestroy } from "@nestjs/common";
import type { Request, Response } from "express";
import { chatChangesQuerySchema, chatMessagesQuerySchema, chatReadPositionSchema, editChatMessageSchema, setChatReactionSchema } from "../../../../libs/contracts/src/chat.js";
import { createChatReportSchema } from "../../../../libs/contracts/src/chat-report.js";
import { createOperationHeader, createOperationSchema } from "../../../../libs/contracts/src/create-operation.js";
import {
  createDirectMessageSchema, directConversationsQuerySchema, openDirectConversationSchema, removeDirectMessageSchema,
} from "../../../../libs/contracts/src/direct-message.js";
import { AUTH } from "../auth/auth.js";
import type { PlatformAuth } from "../auth/auth.js";
import { platformAccount, SessionGuard } from "../auth/session.guard.js";
import { streamWakeups } from "../chat/wakeup-stream.js";
import { DATABASE } from "../db/database.js";
import type { AppDatabase } from "../db/database.js";
import { validation } from "../validation.js";
import { DirectMessageReportsService } from "./direct-message-reports.service.js";
import { DirectMessagesService } from "./direct-messages.service.js";

function operationKey(request: Request) {
  return validation(createOperationSchema, { operationKey: request.get(createOperationHeader) }).operationKey;
}

// Fixed paths (summary, events) are declared before the :conversationId routes so they match first.
@Controller("api/communities/:id/direct-messages")
@UseGuards(SessionGuard)
export class DirectMessagesController implements OnModuleDestroy {
  private readonly closeStreams = new Set<() => void>();

  constructor(
    @Inject(DirectMessagesService) private readonly directMessages: DirectMessagesService,
    @Inject(DirectMessageReportsService) private readonly reports: DirectMessageReportsService,
    @Inject(AUTH) private readonly auth: PlatformAuth,
    @Inject(DATABASE) private readonly db: AppDatabase,
  ) {}

  @Get()
  list(@Req() request: Request, @Param("id") id: string, @Query() query: unknown) {
    return this.directMessages.list(platformAccount(request).id, id, validation(directConversationsQuerySchema, query));
  }

  @Post()
  @HttpCode(200)
  open(@Req() request: Request, @Param("id") id: string, @Body() body: unknown) {
    return this.directMessages.open(platformAccount(request).id, id, operationKey(request), validation(openDirectConversationSchema, body));
  }

  @Get("summary")
  summary(@Req() request: Request, @Param("id") id: string) {
    return this.directMessages.summary(platformAccount(request).id, id);
  }

  @Head("events")
  @HttpCode(204)
  eventsHead(@Req() request: Request, @Param("id") communityId: string) {
    this.directMessages.access(platformAccount(request).id, communityId);
  }

  // One stream per member per community. Its events name only the member's own conversations and carry no content.
  @Get("events")
  events(@Req() request: Request, @Res() response: Response, @Param("id") communityId: string) {
    const accountId = platformAccount(request).id;
    const member = this.directMessages.access(accountId, communityId);
    streamWakeups({
      request, response, auth: this.auth, db: this.db, accountId, streams: this.closeStreams,
      authorize: () => {
        if (this.directMessages.access(accountId, communityId).id !== member.id) throw new Error("Membership changed");
      },
      head: () => this.directMessages.head(accountId, communityId),
      subscribe: (wake) => this.directMessages.subscribe(communityId, member.id, wake),
      data: (head, conversationId) => ({ head, conversationId }),
    });
  }

  @Get(":conversationId")
  conversation(@Req() request: Request, @Param("id") id: string, @Param("conversationId") conversationId: string) {
    return this.directMessages.conversation(platformAccount(request).id, id, conversationId);
  }

  @Get(":conversationId/messages")
  messages(@Req() request: Request, @Param("id") id: string, @Param("conversationId") conversationId: string, @Query() query: unknown) {
    return this.directMessages.messages(platformAccount(request).id, id, conversationId, validation(chatMessagesQuerySchema, query));
  }

  @Post(":conversationId/messages")
  create(@Req() request: Request, @Param("id") id: string, @Param("conversationId") conversationId: string, @Body() body: unknown) {
    return this.directMessages.create(
      platformAccount(request).id, id, conversationId, operationKey(request), validation(createDirectMessageSchema, body),
    );
  }

  @Patch(":conversationId/messages/:messageId")
  edit(
    @Req() request: Request, @Param("id") id: string, @Param("conversationId") conversationId: string, @Param("messageId") messageId: string, @Body() body: unknown,
  ) {
    return this.directMessages.edit(platformAccount(request).id, id, conversationId, messageId, validation(editChatMessageSchema, body));
  }

  @Delete(":conversationId/messages/:messageId")
  remove(
    @Req() request: Request, @Param("id") id: string, @Param("conversationId") conversationId: string, @Param("messageId") messageId: string, @Body() body: unknown,
  ) {
    return this.directMessages.remove(platformAccount(request).id, id, conversationId, messageId, validation(removeDirectMessageSchema, body));
  }

  @Put(":conversationId/messages/:messageId/reactions")
  react(
    @Req() request: Request, @Param("id") id: string, @Param("conversationId") conversationId: string, @Param("messageId") messageId: string, @Body() body: unknown,
  ) {
    return this.directMessages.react(platformAccount(request).id, id, conversationId, messageId, validation(setChatReactionSchema, body));
  }

  @Get(":conversationId/messages/:messageId/report-preview")
  reportPreview(@Req() request: Request, @Param("id") id: string, @Param("conversationId") conversationId: string, @Param("messageId") messageId: string) {
    return this.reports.preview(platformAccount(request).id, id, conversationId, messageId);
  }

  @Post(":conversationId/messages/:messageId/reports")
  report(
    @Req() request: Request, @Param("id") id: string, @Param("conversationId") conversationId: string, @Param("messageId") messageId: string, @Body() body: unknown,
  ) {
    return this.reports.submit(
      platformAccount(request).id, id, conversationId, messageId, operationKey(request), validation(createChatReportSchema, body),
    );
  }

  @Get(":conversationId/changes")
  changes(@Req() request: Request, @Param("id") id: string, @Param("conversationId") conversationId: string, @Query() query: unknown) {
    return this.directMessages.changes(platformAccount(request).id, id, conversationId, validation(chatChangesQuerySchema, query));
  }

  @Get(":conversationId/read")
  read(@Req() request: Request, @Param("id") id: string, @Param("conversationId") conversationId: string) {
    return this.directMessages.read(platformAccount(request).id, id, conversationId);
  }

  @Put(":conversationId/read")
  updateRead(@Req() request: Request, @Param("id") id: string, @Param("conversationId") conversationId: string, @Body() body: unknown) {
    return this.directMessages.updateRead(platformAccount(request).id, id, conversationId, validation(chatReadPositionSchema, body).sequence);
  }

  @Put(":conversationId/mute")
  mute(@Req() request: Request, @Param("id") id: string, @Param("conversationId") conversationId: string) {
    return this.directMessages.setMuted(platformAccount(request).id, id, conversationId, true);
  }

  @Delete(":conversationId/mute")
  unmute(@Req() request: Request, @Param("id") id: string, @Param("conversationId") conversationId: string) {
    return this.directMessages.setMuted(platformAccount(request).id, id, conversationId, false);
  }

  @Put(":conversationId/block")
  block(@Req() request: Request, @Param("id") id: string, @Param("conversationId") conversationId: string) {
    return this.directMessages.setBlocked(platformAccount(request).id, id, conversationId, true);
  }

  @Delete(":conversationId/block")
  unblock(@Req() request: Request, @Param("id") id: string, @Param("conversationId") conversationId: string) {
    return this.directMessages.setBlocked(platformAccount(request).id, id, conversationId, false);
  }

  onModuleDestroy() {
    for (const close of [...this.closeStreams]) close();
  }
}
