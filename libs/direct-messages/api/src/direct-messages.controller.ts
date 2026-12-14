import { Body, Controller, Delete, Get, Head, Header, HttpCode, Inject, Param, Patch, Post, Put, Query, Req, Res, StreamableFile, UseGuards } from "@nestjs/common";
import type { OnModuleDestroy } from "@nestjs/common";
import type { Request, Response } from "express";
import { chatChangesQuerySchema, chatMessagesQuerySchema, chatReadPositionSchema, editChatMessageSchema, setChatReactionSchema } from "#contracts/chat";
import { setChatPollSchema } from "#contracts/chat-poll";
import { createOperationHeader, createOperationSchema } from "#contracts/create-operation";
import {
  createDirectMessageSchema, directConversationsQuerySchema, openDirectConversationSchema, removeDirectMessageSchema,
} from "#direct-messages/contracts";
import type { Database, SessionAuth } from "#platform/api";
import { streamWakeups } from "#messaging/api";
import { AUTH, platformAccount, SessionGuard, DATABASE, validation } from "#platform/api";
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
    @Inject(AUTH) private readonly auth: SessionAuth,
    @Inject(DATABASE) private readonly db: Database,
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

  @Get(":conversationId/changes")
  changes(@Req() request: Request, @Param("id") id: string, @Param("conversationId") conversationId: string, @Query() query: unknown) {
    return this.directMessages.changes(platformAccount(request).id, id, conversationId, validation(chatChangesQuerySchema, query));
  }

  @Put(":conversationId/messages/:messageId/poll")
  poll(
    @Req() request: Request, @Param("id") id: string, @Param("conversationId") conversationId: string, @Param("messageId") messageId: string, @Body() body: unknown,
  ) {
    return this.directMessages.setPoll(platformAccount(request).id, id, conversationId, messageId, validation(setChatPollSchema, body));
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

  // Photos in direct messages. The files are in Chat's photo store, reached through `MESSAGE_PHOTOS`. Images are private:
  // only the reader's own browser may keep one. Access is checked on every request.
  @Post(":conversationId/photos")
  uploadPhoto(@Req() request: Request, @Param("id") id: string, @Param("conversationId") conversationId: string, @Body() data: unknown) {
    return this.directMessages.uploadPhoto(platformAccount(request).id, id, conversationId, operationKey(request), data);
  }

  @Get(":conversationId/messages/:messageId/photo")
  @Header("Cache-Control", "private, max-age=300")
  async photo(@Req() request: Request, @Param("id") id: string, @Param("conversationId") conversationId: string, @Param("messageId") messageId: string) {
    return new StreamableFile(await this.directMessages.readPhoto(platformAccount(request).id, id, conversationId, messageId), { type: "image/webp" });
  }

  onModuleDestroy() {
    for (const close of [...this.closeStreams]) close();
  }
}
