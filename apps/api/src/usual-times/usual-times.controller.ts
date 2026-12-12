import { Body, Controller, Get, HttpCode, Inject, Put, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { platformAccount, SessionGuard } from "../auth/session.guard.js";
import { UsualTimesService } from "./usual-times.service.js";

/** Usual times belong to the signed-in platform account; no route names an account or a community. */
@Controller("api/account/usual-times")
@UseGuards(SessionGuard)
export class UsualTimesController {
  constructor(@Inject(UsualTimesService) private readonly usualTimes: UsualTimesService) {}

  @Get()
  read(@Req() request: Request) {
    return this.usualTimes.read(platformAccount(request).id);
  }

  @Put()
  save(@Req() request: Request, @Body() body: unknown) {
    return this.usualTimes.save(platformAccount(request).id, body);
  }

  @Put("confirm")
  @HttpCode(204)
  confirm(@Req() request: Request) {
    this.usualTimes.confirm(platformAccount(request).id);
  }

  @Put("dismiss")
  @HttpCode(204)
  dismiss(@Req() request: Request) {
    this.usualTimes.dismiss(platformAccount(request).id);
  }
}
