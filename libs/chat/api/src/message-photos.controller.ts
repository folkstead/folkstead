import { Body, Controller, Get, Header, Inject, Param, Post, Req, StreamableFile, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { createOperationHeader, createOperationSchema } from "#contracts/create-operation";
import { platformAccount, SessionGuard, validation } from "#platform/api";
import { ChatPhotoPlaces } from "./chat-photo-places.js";

function operationKey(request: Request) {
  return validation(createOperationSchema, { operationKey: request.get(createOperationHeader) }).operationKey;
}

const webp = { type: "image/webp" };

// Photos in direct messages, at the Direct Messages paths. Chat hosts them because it owns the photo store.
// Images are private: only the reader's own browser may keep one. Access is checked on every request.
@Controller("api/communities/:id/direct-messages")
@UseGuards(SessionGuard)
export class DirectMessagePhotosController {
  constructor(@Inject(ChatPhotoPlaces) private readonly places: ChatPhotoPlaces) {}

  @Post(":conversationId/photos")
  upload(@Req() request: Request, @Param("id") id: string, @Param("conversationId") conversationId: string, @Body() data: unknown) {
    return this.places.uploadToConversation(platformAccount(request).id, id, conversationId, operationKey(request), data);
  }

  @Get(":conversationId/messages/:messageId/photo")
  @Header("Cache-Control", "private, max-age=300")
  async photo(@Req() request: Request, @Param("id") id: string, @Param("conversationId") conversationId: string, @Param("messageId") messageId: string) {
    return new StreamableFile(await this.places.readFromConversation(platformAccount(request).id, id, conversationId, messageId), webp);
  }
}

// Photos on Discussion topics and replies, at the Discussions paths.
@Controller("api/communities/:id/threads")
@UseGuards(SessionGuard)
export class DiscussionPhotosController {
  constructor(@Inject(ChatPhotoPlaces) private readonly places: ChatPhotoPlaces) {}

  @Post("photos")
  upload(@Req() request: Request, @Param("id") id: string, @Body() data: unknown) {
    return this.places.uploadToDiscussions(platformAccount(request).id, id, operationKey(request), data);
  }

  @Get(":threadId/photo")
  @Header("Cache-Control", "private, max-age=300")
  async topicPhoto(@Req() request: Request, @Param("id") id: string, @Param("threadId") threadId: string) {
    return new StreamableFile(await this.places.readFromDiscussion(platformAccount(request).id, id, threadId), webp);
  }

  @Get(":threadId/replies/:replyId/photo")
  @Header("Cache-Control", "private, max-age=300")
  async replyPhoto(@Req() request: Request, @Param("id") id: string, @Param("threadId") threadId: string, @Param("replyId") replyId: string) {
    return new StreamableFile(await this.places.readFromDiscussion(platformAccount(request).id, id, threadId, replyId), webp);
  }
}
