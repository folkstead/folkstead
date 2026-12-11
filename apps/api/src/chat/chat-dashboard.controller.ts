import { Controller, Get, Inject, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { platformAccount, SessionGuard } from "../auth/session.guard.js";
import { ChatService } from "./chat.service.js";

@Controller("api/me/communities/dashboard")
@UseGuards(SessionGuard)
export class ChatDashboardController {
  constructor(@Inject(ChatService) private readonly chat: ChatService) {}

  @Get("announcements")
  announcements(@Req() request: Request) {
    return this.chat.unreadCommunities(platformAccount(request).id, "announcements");
  }

  @Get("chat")
  communityChat(@Req() request: Request) {
    return this.chat.unreadCommunities(platformAccount(request).id, "community");
  }
}
