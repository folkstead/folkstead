import { Body, Controller, Get, Inject, Param, Put, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { platformAccount, SessionGuard } from "#platform/api";
import { CommunityHelpService } from "./community-help.service.js";

@Controller("api/communities/:id")
@UseGuards(SessionGuard)
export class CommunityHelpController {
  constructor(@Inject(CommunityHelpService) private readonly help: CommunityHelpService) {}

  @Get("help")
  read(@Req() request: Request, @Param("id") id: string) {
    return this.help.read(platformAccount(request).id, id);
  }

  @Get("settings/help")
  settings(@Req() request: Request, @Param("id") id: string) {
    return this.help.settings(platformAccount(request).id, id);
  }

  @Put("settings/help")
  save(@Req() request: Request, @Param("id") id: string, @Body() body: unknown) {
    return this.help.save(platformAccount(request).id, id, body);
  }
}
