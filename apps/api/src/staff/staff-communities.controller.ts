import { Body, Controller, Get, Inject, Param, Patch, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { updateStaffCommunityAccessSchema } from "#contracts/staff-communities";
import { platformAccount, SessionGuard, validation } from "#platform/api";
import { StaffCommunitiesService } from "./staff-communities.service.js";

@Controller("api/staff")
@UseGuards(SessionGuard)
export class StaffCommunitiesController {
  constructor(@Inject(StaffCommunitiesService) private readonly communities: StaffCommunitiesService) {}

  @Get("communities")
  list(@Req() request: Request) {
    return this.communities.list(platformAccount(request).id);
  }

  @Get("communities/:id")
  detail(@Req() request: Request, @Param("id") id: string) {
    return this.communities.detail(platformAccount(request).id, id);
  }

  @Patch("communities/:id/access")
  update(@Req() request: Request, @Param("id") id: string, @Body() body: unknown) {
    return this.communities.update(platformAccount(request).id, id, validation(updateStaffCommunityAccessSchema, body));
  }
}
