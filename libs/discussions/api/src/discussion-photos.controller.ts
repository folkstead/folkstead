import { Body, Controller, Get, Header, Inject, Param, Post, Req, StreamableFile, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { createOperationHeader, createOperationSchema } from "#contracts/create-operation";
import { platformAccount, SessionGuard, validation } from "#platform/api";
import { ConversationsService } from "./conversations.service.js";

const webp = { type: "image/webp" };

// Photos on Discussion topics and replies. The files are in Chat's photo store, reached through `MESSAGE_PHOTOS`.
// Images are private: only the reader's own browser may keep one. Access is checked on every request.
@Controller("api/communities/:id/threads")
@UseGuards(SessionGuard)
export class DiscussionPhotosController {
  constructor(@Inject(ConversationsService) private readonly conversations: ConversationsService) {}

  @Post("photos")
  upload(@Req() request: Request, @Param("id") id: string, @Body() data: unknown) {
    const { operationKey } = validation(createOperationSchema, { operationKey: request.get(createOperationHeader) });
    return this.conversations.uploadPhoto(platformAccount(request).id, id, operationKey, data);
  }

  @Get(":threadId/photo")
  @Header("Cache-Control", "private, max-age=300")
  async topicPhoto(@Req() request: Request, @Param("id") id: string, @Param("threadId") threadId: string) {
    return new StreamableFile(await this.conversations.readPhoto(platformAccount(request).id, id, threadId), webp);
  }

  @Get(":threadId/replies/:replyId/photo")
  @Header("Cache-Control", "private, max-age=300")
  async replyPhoto(@Req() request: Request, @Param("id") id: string, @Param("threadId") threadId: string, @Param("replyId") replyId: string) {
    return new StreamableFile(await this.conversations.readPhoto(platformAccount(request).id, id, threadId, replyId), webp);
  }
}
