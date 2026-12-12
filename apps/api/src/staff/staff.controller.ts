import { Body, Controller, Get, Header, HttpCode, Inject, Param, Post, Query, Req, StreamableFile, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { chatReportListQuerySchema, resolveStaffChatReportSchema } from "../../../../libs/contracts/src/chat-report.js";
import { createOperationHeader, createOperationSchema } from "../../../../libs/contracts/src/create-operation.js";
import { platformAccount, SessionGuard } from "../auth/session.guard.js";
import { validation } from "../validation.js";
import { StaffReportsService } from "./staff-reports.service.js";

function operationKey(request: Request) {
  return validation(createOperationSchema, { operationKey: request.get(createOperationHeader) }).operationKey;
}

@Controller("api/staff")
@UseGuards(SessionGuard)
export class StaffController {
  constructor(@Inject(StaffReportsService) private readonly reports: StaffReportsService) {}

  @Get("session")
  session(@Req() request: Request) {
    return this.reports.session(platformAccount(request).id);
  }

  @Get("chat-reports")
  list(@Req() request: Request, @Query() query: unknown) {
    return this.reports.list(platformAccount(request).id, validation(chatReportListQuerySchema, query));
  }

  @Get("chat-reports/:reportId")
  detail(@Req() request: Request, @Param("reportId") reportId: string) {
    return this.reports.detail(platformAccount(request).id, reportId);
  }

  @Get("chat-reports/:reportId/photo")
  @Header("Cache-Control", "private, no-store")
  async photo(@Req() request: Request, @Param("reportId") reportId: string) {
    return new StreamableFile(await this.reports.evidencePhoto(platformAccount(request).id, reportId), { type: "image/webp" });
  }

  @Post("chat-reports/:reportId/resolve")
  @HttpCode(200)
  resolve(@Req() request: Request, @Param("reportId") reportId: string, @Body() body: unknown) {
    return this.reports.resolve(platformAccount(request).id, reportId, operationKey(request), validation(resolveStaffChatReportSchema, body));
  }
}
