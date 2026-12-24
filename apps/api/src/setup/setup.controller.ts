import { Body, Controller, Get, HttpCode, Inject, Param, Post, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { finishCommunitySetupSchema, skipAccountSetupStepSchema, skipCommunitySetupStepSchema } from "#contracts/setup";
import { platformAccount, SessionGuard, validation } from "#platform/api";
import { SetupService } from "./setup.service.js";

/** Guided setup. The account's checklist names no community, and a community's checklist is the caller's own membership there. */
@Controller("api")
@UseGuards(SessionGuard)
export class SetupController {
  constructor(@Inject(SetupService) private readonly setup: SetupService) {}

  @Get("account/setup")
  account(@Req() request: Request) {
    return this.setup.account(platformAccount(request));
  }

  @Post("account/setup/skip")
  @HttpCode(200)
  skipAccount(@Req() request: Request, @Body() body: unknown) {
    return this.setup.skipAccount(platformAccount(request), validation(skipAccountSetupStepSchema, body).step);
  }

  @Post("account/setup/complete")
  @HttpCode(200)
  completeAccount(@Req() request: Request) {
    return this.setup.completeAccount(platformAccount(request));
  }

  @Get("communities/:id/setup")
  community(@Req() request: Request, @Param("id") id: string) {
    return this.setup.community(platformAccount(request).id, id);
  }

  @Post("communities/:id/setup/skip")
  @HttpCode(200)
  skipCommunity(@Req() request: Request, @Param("id") id: string, @Body() body: unknown) {
    const { step, sequence } = validation(skipCommunitySetupStepSchema, body);
    return this.setup.skipCommunity(platformAccount(request).id, id, step, sequence);
  }

  @Post("communities/:id/setup/complete")
  @HttpCode(200)
  completeCommunity(@Req() request: Request, @Param("id") id: string, @Body() body: unknown) {
    return this.setup.completeCommunity(platformAccount(request).id, id, validation(finishCommunitySetupSchema, body ?? {}).sequence);
  }
}
