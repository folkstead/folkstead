import { Controller, Get, Inject, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { platformAccount, SessionGuard } from "../auth/session.guard.js";
import { MeetupsService } from "./meetups.service.js";

@Controller("api/me/communities/dashboard")
@UseGuards(SessionGuard)
export class MeetupDashboardController {
  constructor(@Inject(MeetupsService) private readonly meetups: MeetupsService) {}

  @Get()
  get(@Req() request: Request) {
    return this.meetups.dashboard(platformAccount(request).id);
  }
}
