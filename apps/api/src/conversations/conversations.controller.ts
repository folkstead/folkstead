import { Body, Controller, Get, Inject, Param, Post, Put, Query, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { createReplySchema, createThreadSchema, cursorQuerySchema, setOutcomeSchema, threadListQuerySchema } from "../../../../libs/contracts/src/conversation.js";
import { createOperationHeader, createOperationSchema } from "../../../../libs/contracts/src/create-operation.js";
import { platformAccount, SessionGuard } from "../auth/session.guard.js";
import { validation } from "../validation.js";
import { ConversationsService } from "./conversations.service.js";

@Controller("api/communities/:id/threads")
@UseGuards(SessionGuard)
export class ConversationsController {
  constructor(@Inject(ConversationsService) private readonly conversations: ConversationsService) {}

  @Get()
  threads(@Req() request: Request, @Param("id") id: string, @Query() query: unknown) {
    return this.conversations.threads(platformAccount(request).id, id, validation(threadListQuerySchema, query).cursor);
  }

  @Post()
  create(@Req() request: Request, @Param("id") id: string, @Body() body: unknown) {
    const { operationKey } = validation(createOperationSchema, { operationKey: request.get(createOperationHeader) });
    return this.conversations.createThread(platformAccount(request).id, id, operationKey, validation(createThreadSchema, body));
  }

  @Get(":threadId")
  thread(@Req() request: Request, @Param("id") id: string, @Param("threadId") threadId: string) {
    return this.conversations.thread(platformAccount(request).id, id, threadId);
  }

  @Put(":threadId/outcome")
  outcome(@Req() request: Request, @Param("id") id: string, @Param("threadId") threadId: string, @Body() body: unknown) {
    return this.conversations.setOutcome(platformAccount(request).id, id, threadId, validation(setOutcomeSchema, body));
  }

  @Get(":threadId/replies")
  replies(@Req() request: Request, @Param("id") id: string, @Param("threadId") threadId: string, @Query() query: unknown) {
    return this.conversations.replies(platformAccount(request).id, id, threadId, validation(cursorQuerySchema, query).cursor);
  }

  @Post(":threadId/replies")
  reply(@Req() request: Request, @Param("id") id: string, @Param("threadId") threadId: string, @Body() body: unknown) {
    const { operationKey } = validation(createOperationSchema, { operationKey: request.get(createOperationHeader) });
    return this.conversations.addReply(platformAccount(request).id, id, threadId, operationKey, validation(createReplySchema, body));
  }
}
