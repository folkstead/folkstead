import { Controller, Get, Inject, Param, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { platformAccount, SessionGuard } from "../auth/session.guard.js";
import { MembersService } from "./members.service.js";

@Controller("api/communities/:id/members")
@UseGuards(SessionGuard)
export class MembersController {
  constructor(@Inject(MembersService) private readonly members: MembersService) {}

  @Get()
  list(@Req() request: Request, @Param("id") id: string) {
    return this.members.list(platformAccount(request).id, id);
  }
}
