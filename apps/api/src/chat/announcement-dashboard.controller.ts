import { Controller, Get, Inject, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { platformAccount, SessionGuard } from "../auth/session.guard.js";
import { ChatService } from "./chat.service.js";

@Controller("api/me/communities/dashboard/announcements")
@UseGuards(SessionGuard)
export class AnnouncementDashboardController {
  constructor(@Inject(ChatService) private readonly chat: ChatService) {}

  @Get()
  get(@Req() request: Request) {
    return this.chat.unreadAnnouncements(platformAccount(request).id);
  }
}
