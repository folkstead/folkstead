import { Body, ConflictException, Controller, Get, Inject, Param, Post, Req } from "@nestjs/common";
import type { Request } from "express";
import { accountChangedCode, accountHeader } from "#contracts/account";
import { InvitationsService } from "#invitations/api";
import { invitationRegistrationSchema } from "#invitations/contracts";
import { AUTH, DATABASE, readPlatformSession, validation } from "#platform/api";
import type { Database } from "#platform/api";
import type { PlatformAuth } from "./auth.js";
import { InvitationEnrollment } from "./invitation-enrollment.js";

@Controller("api/invitations/:token/enrollment")
export class InvitationEnrollmentController {
  constructor(
    @Inject(AUTH) private readonly auth: PlatformAuth,
    @Inject(DATABASE) private readonly db: Database,
    @Inject(InvitationEnrollment) private readonly enrollment: InvitationEnrollment,
    @Inject(InvitationsService) private readonly invitations: InvitationsService,
  ) {}

  @Get()
  preview(@Param("token") token: string) {
    return this.invitations.enrollmentPreview(token);
  }

  @Post()
  async register(@Param("token") token: string, @Body() body: unknown, @Req() request: Request) {
    const session = await readPlatformSession(this.auth, this.db, request.headers);
    if (session.status === "active") {
      const claimed = request.get(accountHeader);
      throw new ConflictException({ code: claimed !== undefined && claimed !== session.account.id ? accountChangedCode : "ALREADY_SIGNED_IN" });
    }
    const { enrollmentKey, username, password, acceptance } = validation(invitationRegistrationSchema, body);
    return this.enrollment.register({ invitationToken: token, enrollmentKey }, username, password, acceptance);
  }
}
