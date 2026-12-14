import { Controller, Inject, Param, Post, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { APP_CONFIG, DATABASE, platformAccount, SessionGuard } from "#platform/api";
import type { Database } from "#platform/api";
import type { AppConfig } from "../config.js";
import { issueCommunityPasswordReset } from "./community-password-reset.js";

@Controller("api/communities/:communityId/members/:memberId/password-reset-link")
@UseGuards(SessionGuard)
export class CommunityPasswordResetController {
  constructor(@Inject(DATABASE) private readonly db: Database, @Inject(APP_CONFIG) private readonly config: AppConfig) {}

  @Post()
  issue(@Req() request: Request, @Param("communityId") communityId: string, @Param("memberId") memberId: string) {
    return issueCommunityPasswordReset(this.db, this.config.origin, platformAccount(request), communityId, memberId);
  }
}
