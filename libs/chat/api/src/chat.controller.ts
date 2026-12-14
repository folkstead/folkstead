import { Body, Controller, Delete, Get, Head, Header, HttpCode, Inject, Param, Patch, Post, Put, Query, Req, Res, StreamableFile, UseGuards } from "@nestjs/common";
import type { OnModuleDestroy } from "@nestjs/common";
import type { Request, Response } from "express";
import { createOperationHeader, createOperationSchema } from "#contracts/create-operation";
import { chatSearchQuerySchema, createChatMessageSchema, setChatPinSchema } from "#chat/contracts";
import { chatChangesQuerySchema, chatFeedSchema, chatMessagesQuerySchema, chatPinsQuerySchema, chatReadPositionSchema, editChatMessageSchema, removeChatMessageSchema, setChatReactionSchema } from "#contracts/chat";
import type { ChatFeed } from "#contracts/chat";
import { setChatPollSchema } from "#contracts/chat-poll";
import { mentionSuggestionsQuerySchema } from "#contracts/mention";
import type { Database, SessionAuth } from "#platform/api";
import { ChatPhotoPlaces } from "./chat-photo-places.js";
import { ChatService } from "./chat.service.js";
import { AUTH, platformAccount, SessionGuard, DATABASE, validation } from "#platform/api";
import { streamWakeups } from "#messaging/api";

function operationKey(request: Request) {
  return validation(createOperationSchema, { operationKey: request.get(createOperationHeader) }).operationKey;
}

function feed(value: string): ChatFeed {
  return validation(chatFeedSchema, value);
}

@Controller("api/communities/:id/chat/:feed")
@UseGuards(SessionGuard)
export class ChatController implements OnModuleDestroy {
  private readonly closeStreams = new Set<() => void>();

  constructor(
    @Inject(ChatService) private readonly chat: ChatService,
    @Inject(ChatPhotoPlaces) private readonly photos: ChatPhotoPlaces,
    @Inject(AUTH) private readonly auth: SessionAuth,
    @Inject(DATABASE) private readonly db: Database,
  ) {}

  @Get("messages")
  messages(@Req() request: Request, @Param("id") id: string, @Param("feed") value: string, @Query() query: unknown) {
    return this.chat.messages(platformAccount(request).id, id, feed(value), validation(chatMessagesQuerySchema, query));
  }

  @Post("messages")
  create(@Req() request: Request, @Param("id") id: string, @Param("feed") value: string, @Body() body: unknown) {
    return this.chat.create(platformAccount(request).id, id, feed(value), operationKey(request), validation(createChatMessageSchema, body));
  }

  @Post("photos")
  uploadPhoto(@Req() request: Request, @Param("id") id: string, @Param("feed") value: string, @Body() data: unknown) {
    return this.photos.uploadToFeed(platformAccount(request).id, id, feed(value), operationKey(request), data);
  }

  // Private: only the reader's own browser may keep it. Access is checked on every request.
  @Get("messages/:messageId/photo")
  @Header("Cache-Control", "private, max-age=300")
  async photo(@Req() request: Request, @Param("id") id: string, @Param("feed") value: string, @Param("messageId") messageId: string) {
    return new StreamableFile(await this.photos.readFromFeed(platformAccount(request).id, id, feed(value), messageId), { type: "image/webp" });
  }

  @Patch("messages/:messageId")
  edit(@Req() request: Request, @Param("id") id: string, @Param("feed") value: string, @Param("messageId") messageId: string, @Body() body: unknown) {
    return this.chat.edit(platformAccount(request).id, id, feed(value), messageId, validation(editChatMessageSchema, body));
  }

  @Delete("messages/:messageId")
  remove(@Req() request: Request, @Param("id") id: string, @Param("feed") value: string, @Param("messageId") messageId: string, @Body() body: unknown) {
    return this.chat.remove(platformAccount(request).id, id, feed(value), messageId, validation(removeChatMessageSchema, body));
  }

  @Put("messages/:messageId/reactions")
  reaction(@Req() request: Request, @Param("id") id: string, @Param("feed") value: string, @Param("messageId") messageId: string, @Body() body: unknown) {
    return this.chat.react(platformAccount(request).id, id, feed(value), messageId, validation(setChatReactionSchema, body));
  }

  @Put("messages/:messageId/pin")
  pin(@Req() request: Request, @Param("id") id: string, @Param("feed") value: string, @Param("messageId") messageId: string, @Body() body: unknown) {
    return this.chat.pin(platformAccount(request).id, id, feed(value), messageId, validation(setChatPinSchema, body));
  }

  @Put("messages/:messageId/poll")
  poll(@Req() request: Request, @Param("id") id: string, @Param("feed") value: string, @Param("messageId") messageId: string, @Body() body: unknown) {
    return this.chat.setPoll(platformAccount(request).id, id, feed(value), messageId, validation(setChatPollSchema, body));
  }

  @Get("pins")
  pins(@Req() request: Request, @Param("id") id: string, @Param("feed") value: string, @Query() query: unknown) {
    return this.chat.pins(platformAccount(request).id, id, feed(value), validation(chatPinsQuerySchema, query));
  }

  @Get("changes")
  changes(@Req() request: Request, @Param("id") id: string, @Param("feed") value: string, @Query() query: unknown) {
    return this.chat.changes(platformAccount(request).id, id, feed(value), validation(chatChangesQuerySchema, query));
  }

  @Get("read")
  read(@Req() request: Request, @Param("id") id: string, @Param("feed") value: string) {
    return this.chat.read(platformAccount(request).id, id, feed(value));
  }

  @Put("read")
  updateRead(@Req() request: Request, @Param("id") id: string, @Param("feed") value: string, @Body() body: unknown) {
    const input = validation(chatReadPositionSchema, body);
    return this.chat.updateRead(platformAccount(request).id, id, feed(value), input.sequence);
  }

  @Head("events")
  @HttpCode(204)
  eventsHead(@Req() request: Request, @Param("id") communityId: string, @Param("feed") value: string) {
    this.chat.feedAccess(platformAccount(request).id, communityId, feed(value));
  }

  @Get("events")
  events(@Req() request: Request, @Res() response: Response, @Param("id") communityId: string, @Param("feed") value: string) {
    const selectedFeed = feed(value);
    const accountId = platformAccount(request).id;
    const member = this.chat.feedAccess(accountId, communityId, selectedFeed);
    streamWakeups({
      request, response, auth: this.auth, db: this.db, accountId, streams: this.closeStreams,
      authorize: () => {
        if (this.chat.feedAccess(accountId, communityId, selectedFeed).id !== member.id) throw new Error("Membership changed");
      },
      head: () => this.chat.head(accountId, communityId, selectedFeed),
      subscribe: (wake) => this.chat.subscribe(communityId, selectedFeed, wake),
      data: (head) => ({ head }),
    });
  }

  onModuleDestroy() {
    for (const close of [...this.closeStreams]) close();
  }
}

@Controller("api/communities/:id/chat")
@UseGuards(SessionGuard)
export class ChatSearchController {
  constructor(@Inject(ChatService) private readonly chat: ChatService) {}

  @Get("search")
  search(@Req() request: Request, @Param("id") id: string, @Query() query: unknown) {
    return this.chat.search(platformAccount(request).id, id, validation(chatSearchQuerySchema, query));
  }
}

@Controller("api/communities/:id/chat")
@UseGuards(SessionGuard)
export class ChatUnreadController {
  constructor(@Inject(ChatService) private readonly chat: ChatService) {}

  @Get("unread")
  unread(@Req() request: Request, @Param("id") id: string) {
    return this.chat.unreadSummary(platformAccount(request).id, id);
  }
}

@Controller("api/communities/:id/mention-suggestions")
@UseGuards(SessionGuard)
export class ChatMentionSuggestionsController {
  constructor(@Inject(ChatService) private readonly chat: ChatService) {}

  @Get()
  suggestions(@Req() request: Request, @Param("id") id: string, @Query() query: unknown) {
    return this.chat.mentionSuggestions(platformAccount(request).id, id, validation(mentionSuggestionsQuerySchema, query));
  }
}
