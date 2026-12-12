import { Controller, Get, Inject, Param, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { platformAccount, SessionGuard } from "../auth/session.guard.js";
import { SuggestedTimesService } from "./suggested-times.service.js";

@Controller("api/communities/:id/suggested-times")
@UseGuards(SessionGuard)
export class SuggestedTimesController {
  constructor(@Inject(SuggestedTimesService) private readonly suggestedTimes: SuggestedTimesService) {}

  @Get()
  read(@Req() request: Request, @Param("id") id: string) {
    return this.suggestedTimes.read(platformAccount(request).id, id);
  }
}
