import { Controller, Get, Inject, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { platformAccount, SessionGuard } from "../auth/session.guard.js";
import { ChatService } from "./chat.service.js";

@Controller("api/me/communities/unread")
@UseGuards(SessionGuard)
export class ChatUnreadTotalsController {
  constructor(@Inject(ChatService) private readonly chat: ChatService) {}

  @Get()
  totals(@Req() request: Request) {
    return this.chat.unreadTotals(platformAccount(request).id);
  }
}
