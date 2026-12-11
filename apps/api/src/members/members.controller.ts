import { Body, Controller, Get, Inject, Param, Patch, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { updateMemberAccessSchema } from "../../../../libs/contracts/src/members.js";
import { platformAccount, SessionGuard } from "../auth/session.guard.js";
import { validation } from "../validation.js";
import { MembersService } from "./members.service.js";

@Controller("api/communities/:id/members")
@UseGuards(SessionGuard)
export class MembersController {
  constructor(@Inject(MembersService) private readonly members: MembersService) {}

  @Get()
  list(@Req() request: Request, @Param("id") id: string) {
    return this.members.list(platformAccount(request).id, id);
  }

  @Get("access")
  listAccess(@Req() request: Request, @Param("id") id: string) {
    return this.members.listAccess(platformAccount(request).id, id);
  }

  @Patch(":membershipId/access")
  updateAccess(
    @Req() request: Request,
    @Param("id") id: string,
    @Param("membershipId") membershipId: string,
    @Body() body: unknown,
  ) {
    return this.members.updateAccess(
      platformAccount(request).id,
      id,
      membershipId,
      validation(updateMemberAccessSchema, body),
    );
  }
}
