import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Put, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { platformAccount, SessionGuard } from "../auth/session.guard.js";
import { ProfileDatesService } from "./profile-dates.service.js";

@Controller("api/communities/:id")
@UseGuards(SessionGuard)
export class ProfileDatesController {
  constructor(@Inject(ProfileDatesService) private readonly profileDates: ProfileDatesService) {}

  @Get("profile-dates/settings")
  settings(@Req() request: Request, @Param("id") id: string) {
    return this.profileDates.settings(platformAccount(request).id, id);
  }

  @Put("profile-dates/settings")
  updateSettings(@Req() request: Request, @Param("id") id: string, @Body() body: unknown) {
    return this.profileDates.updateSettings(platformAccount(request).id, id, body);
  }

  @Get("profile-dates/me")
  self(@Req() request: Request, @Param("id") id: string) {
    return this.profileDates.self(platformAccount(request).id, id);
  }

  @Get("profile-dates/me/required")
  required(@Req() request: Request, @Param("id") id: string) {
    return this.profileDates.required(platformAccount(request).id, id);
  }

  @Put("profile-dates/me/required/dismissal")
  @HttpCode(204)
  dismissRequired(@Req() request: Request, @Param("id") id: string, @Body() body: unknown) {
    this.profileDates.dismissRequired(platformAccount(request).id, id, body);
  }

  @Get("profile-dates/required-counts")
  requiredCounts(@Req() request: Request, @Param("id") id: string) {
    return this.profileDates.requiredCounts(platformAccount(request).id, id);
  }

  @Put("profile-dates/me/:fieldId")
  @HttpCode(204)
  saveEntry(@Req() request: Request, @Param("id") id: string, @Param("fieldId") fieldId: string, @Body() body: unknown) {
    this.profileDates.changeEntry(platformAccount(request).id, id, fieldId, "save", body);
  }

  @Delete("profile-dates/me/:fieldId")
  @HttpCode(204)
  clearEntry(@Req() request: Request, @Param("id") id: string, @Param("fieldId") fieldId: string, @Body() body: unknown) {
    this.profileDates.changeEntry(platformAccount(request).id, id, fieldId, "clear", body);
  }

  @Get("members/:membershipId/profile")
  shared(@Req() request: Request, @Param("id") id: string, @Param("membershipId") membershipId: string) {
    return this.profileDates.shared(platformAccount(request).id, id, membershipId);
  }
}
