import { Body, Controller, Get, Inject, Param, Post, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { createChatReportSchema } from "../../../../libs/contracts/src/chat-report.js";
import { createOperationHeader, createOperationSchema } from "../../../../libs/contracts/src/create-operation.js";
import { platformAccount, SessionGuard, validation } from "#platform/api";
import { DirectMessageReportsService } from "./direct-message-reports.service.js";

function operationKey(request: Request) {
  return validation(createOperationSchema, { operationKey: request.get(createOperationHeader) }).operationKey;
}

// Reporting a direct message, at the Direct Messages paths. Reports of both kinds are reviewed together in Chat.
@Controller("api/communities/:id/direct-messages")
@UseGuards(SessionGuard)
export class DirectMessageReportsController {
  constructor(@Inject(DirectMessageReportsService) private readonly reports: DirectMessageReportsService) {}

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
}
