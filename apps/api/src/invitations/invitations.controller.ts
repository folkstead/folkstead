import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { acceptInvitationSchema, issueInvitationSchema } from "../../../../libs/contracts/src/invitation.js";
import { platformAccount, SessionGuard } from "../auth/session.guard.js";
import { validation } from "../validation.js";
import { InvitationsService } from "./invitations.service.js";

@Controller("api")
@UseGuards(SessionGuard)
export class InvitationsController {
  constructor(@Inject(InvitationsService) private readonly invitations: InvitationsService) {}

  @Get("communities/:id/invitations")
  list(@Req() request: Request, @Param("id") id: string) {
    return this.invitations.list(platformAccount(request).id, id);
  }

  @Post("communities/:id/invitations")
  issue(@Req() request: Request, @Param("id") id: string, @Body() body: unknown) {
    const { email } = validation(issueInvitationSchema, body);
    return this.invitations.issue(platformAccount(request).id, id, email);
  }

  @Post("communities/:id/invitations/generate")
  generate(@Req() request: Request, @Param("id") id: string, @Body() body: unknown) {
    const { email } = validation(issueInvitationSchema, body);
    return this.invitations.generate(platformAccount(request).id, id, email);
  }

  @Delete("communities/:id/invitations/:invitationId")
  @HttpCode(204)
  revoke(@Req() request: Request, @Param("id") id: string, @Param("invitationId") invitationId: string) {
    this.invitations.revoke(platformAccount(request).id, id, invitationId);
  }

  @Post("communities/:id/invitations/:invitationId/retry")
  retry(@Req() request: Request, @Param("id") id: string, @Param("invitationId") invitationId: string) {
    return this.invitations.retry(platformAccount(request).id, id, invitationId);
  }

  @Get("invitations/:token")
  preview(@Req() request: Request, @Param("token") token: string) {
    return this.invitations.preview(platformAccount(request).email, token);
  }

  @Post("invitations/:token/accept")
  accept(@Req() request: Request, @Param("token") token: string, @Body() body: unknown) {
    const account = platformAccount(request);
    const { displayName } = validation(acceptInvitationSchema, body);
    return this.invitations.accept(account.id, account.email, token, displayName);
  }
}
