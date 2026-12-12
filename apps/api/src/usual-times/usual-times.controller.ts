import { Body, Controller, Get, HttpCode, Inject, Param, Put, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { platformAccount, SessionGuard } from "../auth/session.guard.js";
import { UsualTimesService } from "./usual-times.service.js";

@Controller("api/communities/:id/usual-times/me")
@UseGuards(SessionGuard)
export class UsualTimesController {
  constructor(@Inject(UsualTimesService) private readonly usualTimes: UsualTimesService) {}

  @Get()
  read(@Req() request: Request, @Param("id") id: string) {
    return this.usualTimes.read(platformAccount(request).id, id);
  }

  @Put()
  save(@Req() request: Request, @Param("id") id: string, @Body() body: unknown) {
    return this.usualTimes.save(platformAccount(request).id, id, body);
  }

  @Put("prompt/dismiss")
  @HttpCode(204)
  dismiss(@Req() request: Request, @Param("id") id: string) {
    this.usualTimes.dismissPrompt(platformAccount(request).id, id);
  }
}
