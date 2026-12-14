import { Body, Controller, HttpCode, Inject, Param, Post, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { activitySearchSchema } from "#contracts/activity-log";
import { DATABASE, MembershipGuard, platformAccount, searchCommunityActivity, SessionGuard, validation } from "#platform/api";
import type { Database } from "#platform/api";

@Controller("api/communities/:id/admin/activity")
@UseGuards(SessionGuard)
export class ActivityLogController {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(MembershipGuard) private readonly memberships: MembershipGuard,
  ) {}

  // Keep display names out of request URLs. Every page rechecks the community's current delegation.
  @Post("search")
  @HttpCode(200)
  search(@Req() request: Request, @Param("id") communityId: string, @Body() body: unknown) {
    return this.db.transaction((tx) => {
      this.memberships.require(platformAccount(request).id, communityId, "activityLog");
      return searchCommunityActivity(tx, communityId, validation(activitySearchSchema, body));
    });
  }
}
