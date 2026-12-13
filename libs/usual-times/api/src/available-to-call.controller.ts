import { Body, Controller, Get, Inject, Param, Put, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { platformAccount, SessionGuard } from "#platform/api";
import { AvailableToCallService } from "./available-to-call.service.js";

/** The caller's own switch in one community. Only an active member of that community reaches it. */
@Controller("api/communities/:id/available-to-call/me")
@UseGuards(SessionGuard)
export class AvailableToCallController {
  constructor(@Inject(AvailableToCallService) private readonly availableToCall: AvailableToCallService) {}

  @Get()
  read(@Req() request: Request, @Param("id") id: string) {
    return this.availableToCall.read(platformAccount(request).id, id);
  }

  @Put()
  save(@Req() request: Request, @Param("id") id: string, @Body() body: unknown) {
    return this.availableToCall.save(platformAccount(request).id, id, body);
  }
}
