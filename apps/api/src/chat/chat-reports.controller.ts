import { Body, Controller, Get, Header, HttpCode, Inject, Param, Post, Query, Req, StreamableFile, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { chatFeedSchema } from "../../../../libs/contracts/src/chat.js";
import { chatReportListQuerySchema, createChatReportSchema, resolveChatReportSchema } from "../../../../libs/contracts/src/chat-report.js";
import { createOperationHeader, createOperationSchema } from "../../../../libs/contracts/src/create-operation.js";
import { platformAccount, SessionGuard } from "../auth/session.guard.js";
import { validation } from "../validation.js";
import { ChatReportsService } from "./chat-reports.service.js";

function operationKey(request: Request) {
  return validation(createOperationSchema, { operationKey: request.get(createOperationHeader) }).operationKey;
}

@Controller("api/communities/:id/chat")
@UseGuards(SessionGuard)
export class ChatReportsController {
  constructor(@Inject(ChatReportsService) private readonly reports: ChatReportsService) {}

  @Get(":feed/messages/:messageId/report-preview")
  preview(@Req() request: Request, @Param("id") id: string, @Param("feed") feed: string, @Param("messageId") messageId: string) {
    return this.reports.preview(platformAccount(request).id, id, validation(chatFeedSchema, feed), messageId);
  }

  @Post(":feed/messages/:messageId/reports")
  submit(@Req() request: Request, @Param("id") id: string, @Param("feed") feed: string, @Param("messageId") messageId: string, @Body() body: unknown) {
    return this.reports.submit(
      platformAccount(request).id, id, validation(chatFeedSchema, feed), messageId, operationKey(request), validation(createChatReportSchema, body),
    );
  }

  @Get("reports/mine")
  mine(@Req() request: Request, @Param("id") id: string) {
    return this.reports.mine(platformAccount(request).id, id);
  }

  @Get("reports/summary")
  summary(@Req() request: Request, @Param("id") id: string) {
    return this.reports.summary(platformAccount(request).id, id);
  }

  @Get("reports")
  list(@Req() request: Request, @Param("id") id: string, @Query() query: unknown) {
    return this.reports.list(platformAccount(request).id, id, validation(chatReportListQuerySchema, query));
  }

  @Get("reports/:reportId")
  detail(@Req() request: Request, @Param("id") id: string, @Param("reportId") reportId: string) {
    return this.reports.detail(platformAccount(request).id, id, reportId);
  }

  @Get("reports/:reportId/photo")
  @Header("Cache-Control", "private, no-store")
  async photo(@Req() request: Request, @Param("id") id: string, @Param("reportId") reportId: string) {
    return new StreamableFile(await this.reports.evidencePhoto(platformAccount(request).id, id, reportId), { type: "image/webp" });
  }

  @Post("reports/:reportId/resolve")
  @HttpCode(200)
  resolve(@Req() request: Request, @Param("id") id: string, @Param("reportId") reportId: string, @Body() body: unknown) {
    return this.reports.resolve(platformAccount(request).id, id, reportId, operationKey(request), validation(resolveChatReportSchema, body));
  }
}
