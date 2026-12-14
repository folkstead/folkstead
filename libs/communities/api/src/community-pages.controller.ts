import { Body, Controller, Get, Inject, Param, Put, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { platformAccount, SessionGuard } from "#platform/api";
import { CommunityPagesService } from "./community-pages.service.js";

@Controller("api/communities/:id")
@UseGuards(SessionGuard)
export class CommunityPagesController {
  constructor(@Inject(CommunityPagesService) private readonly pages: CommunityPagesService) {}

  @Get("pages")
  list(@Req() request: Request, @Param("id") id: string) {
    return this.pages.list(platformAccount(request).id, id);
  }

  @Get("pages/:pageId")
  read(@Req() request: Request, @Param("id") id: string, @Param("pageId") pageId: string) {
    return this.pages.read(platformAccount(request).id, id, pageId);
  }

  @Get("settings/pages")
  settings(@Req() request: Request, @Param("id") id: string) {
    return this.pages.settings(platformAccount(request).id, id);
  }

  @Put("settings/pages")
  save(@Req() request: Request, @Param("id") id: string, @Body() body: unknown) {
    return this.pages.save(platformAccount(request).id, id, body);
  }
}
