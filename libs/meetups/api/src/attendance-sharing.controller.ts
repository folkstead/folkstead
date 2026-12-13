import { Body, Controller, Get, Inject, Param, Put, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { updateAttendanceSharingSchema } from "#meetups/contracts";
import { platformAccount, SessionGuard, validation } from "#platform/api";
import { AttendanceSharingService } from "./attendance-sharing.service.js";

@Controller("api/communities/:id/attendance-sharing/me")
@UseGuards(SessionGuard)
export class AttendanceSharingController {
  constructor(@Inject(AttendanceSharingService) private readonly sharing: AttendanceSharingService) {}

  @Get()
  get(@Req() request: Request, @Param("id") id: string) {
    return this.sharing.get(platformAccount(request).id, id);
  }

  @Put()
  update(@Req() request: Request, @Param("id") id: string, @Body() body: unknown) {
    return this.sharing.update(platformAccount(request).id, id, validation(updateAttendanceSharingSchema, body));
  }
}
