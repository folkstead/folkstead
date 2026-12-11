import { Body, Controller, Delete, Get, Head, HttpCode, Inject, Param, Patch, Post, Put, Query, Req, Res, UseGuards } from "@nestjs/common";
import type { OnModuleDestroy } from "@nestjs/common";
import type { Request, Response } from "express";
import { createOperationHeader, createOperationSchema } from "../../../../libs/contracts/src/create-operation.js";
import {
  chatChangesQuerySchema, chatFeedSchema, chatMessagesQuerySchema, chatPinsQuerySchema, chatReadPositionSchema,
  chatSearchQuerySchema, createChatMessageSchema, editChatMessageSchema, removeChatMessageSchema, setChatPinSchema, setChatReactionSchema,
} from "../../../../libs/contracts/src/chat.js";
import type { ChatFeed } from "../../../../libs/contracts/src/chat.js";
import { AUTH } from "../auth/auth.js";
import type { PlatformAuth } from "../auth/auth.js";
import { platformAccount, readPlatformSession, SessionGuard } from "../auth/session.guard.js";
import { DATABASE } from "../db/database.js";
import type { AppDatabase } from "../db/database.js";
import { validation } from "../validation.js";
import { ChatService } from "./chat.service.js";

const heartbeatMilliseconds = 15_000;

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
    @Inject(AUTH) private readonly auth: PlatformAuth,
    @Inject(DATABASE) private readonly db: AppDatabase,
  ) {}

  @Get("messages")
  messages(@Req() request: Request, @Param("id") id: string, @Param("feed") value: string, @Query() query: unknown) {
    return this.chat.messages(platformAccount(request).id, id, feed(value), validation(chatMessagesQuerySchema, query));
  }

  @Post("messages")
  create(@Req() request: Request, @Param("id") id: string, @Param("feed") value: string, @Body() body: unknown) {
    return this.chat.create(platformAccount(request).id, id, feed(value), operationKey(request), validation(createChatMessageSchema, body));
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
    this.chat.access(platformAccount(request).id, communityId);
    feed(value);
  }

  @Get("events")
  events(@Req() request: Request, @Res() response: Response, @Param("id") communityId: string, @Param("feed") value: string) {
    const selectedFeed = feed(value);
    const accountId = platformAccount(request).id;
    this.chat.access(accountId, communityId);
    response.status(200);
    response.set({
      "Cache-Control": "no-cache, no-store", "Content-Type": "text/event-stream",
      Connection: "keep-alive", "X-Accel-Buffering": "no",
    });
    response.flushHeaders();
    let lastHead = -1;
    let closed = false;
    const sendHead = () => {
      if (closed) return;
      const current = this.chat.head(accountId, communityId, selectedFeed);
      if (current !== lastHead) {
        lastHead = current;
        response.write(`event: wakeup\ndata: ${JSON.stringify({ head: current })}\n\n`);
      }
    };
    let close = () => undefined;
    let verifying = false;
    let verifyAgain = false;
    const verify = async (heartbeatComment = false) => {
      if (closed) return;
      if (verifying) {
        verifyAgain = true;
        return;
      }
      verifying = true;
      try {
        do {
          verifyAgain = false;
          const session = await readPlatformSession(this.auth, this.db, request.headers);
          if (closed) return;
          if (session.status !== "active" || session.account.id !== accountId) {
            close();
            return;
          }
          this.chat.access(accountId, communityId);
          sendHead();
          if (heartbeatComment && !response.writableEnded) response.write(": heartbeat\n\n");
          heartbeatComment = false;
        } while (verifyAgain && !closed);
      } catch {
        close();
      } finally {
        verifying = false;
        if (verifyAgain && !closed) void verify();
      }
    };
    const unsubscribe = this.chat.subscribe(communityId, selectedFeed, () => { void verify(); });
    const heartbeat = setInterval(() => { void verify(true); }, heartbeatMilliseconds);
    close = () => {
      if (closed) return;
      closed = true;
      clearInterval(heartbeat);
      unsubscribe();
      this.closeStreams.delete(close);
      if (!response.writableEnded) response.end();
    };
    this.closeStreams.add(close);
    response.once("close", close);
    sendHead();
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
