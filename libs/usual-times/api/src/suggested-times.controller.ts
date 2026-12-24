import { Body, Controller, Get, HttpCode, Inject, Param, Post, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { platformAccount, SessionGuard } from "#platform/api";
import { SuggestedTimesService } from "./suggested-times.service.js";

@Controller("api/communities/:id/suggested-times")
@UseGuards(SessionGuard)
export class SuggestedTimesController {
  constructor(@Inject(SuggestedTimesService) private readonly suggestedTimes: SuggestedTimesService) {}

  @Get()
  read(@Req() request: Request, @Param("id") id: string) {
    return this.suggestedTimes.read(platformAccount(request).id, id);
  }

  @Post("window")
  @HttpCode(200)
  fit(@Req() request: Request, @Param("id") id: string, @Body() body: unknown) {
    return this.suggestedTimes.fit(platformAccount(request).id, id, body, request.query);
  }
}
