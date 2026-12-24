import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Put, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { platformAccount, SessionGuard } from "#platform/api";
import { ProfileDatesService } from "./profile-dates.service.js";
import { ProfileDefaultsService } from "./profile-defaults.js";

@Controller("api/communities/:id")
@UseGuards(SessionGuard)
export class ProfileDatesController {
  constructor(
    @Inject(ProfileDatesService) private readonly profileDates: ProfileDatesService,
    @Inject(ProfileDefaultsService) private readonly profileDefaults: ProfileDefaultsService,
  ) {}

  @Get("profile-dates/settings")
  settings(@Req() request: Request, @Param("id") id: string) {
    return this.profileDates.settings(platformAccount(request).id, id);
  }

  @Put("profile-dates/settings")
  updateSettings(@Req() request: Request, @Param("id") id: string, @Body() body: unknown) {
    return this.profileDates.updateSettings(platformAccount(request).id, id, body);
  }

  @Get("profile-dates/celebrations")
  celebrationSettings(@Req() request: Request, @Param("id") id: string) {
    return this.profileDates.celebrationSettings(platformAccount(request).id, id);
  }

  @Put("profile-dates/celebrations")
  updateCelebrationSettings(@Req() request: Request, @Param("id") id: string, @Body() body: unknown) {
    return this.profileDates.updateCelebrationSettings(platformAccount(request).id, id, body);
  }

  @Get("profile-defaults")
  defaults(@Req() request: Request, @Param("id") id: string) {
    return this.profileDefaults.read(platformAccount(request).id, id);
  }

  @Post("profile-defaults")
  @HttpCode(204)
  copyDefaults(@Req() request: Request, @Param("id") id: string, @Body() body: unknown) {
    this.profileDefaults.copy(platformAccount(request).id, id, body);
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

  @Put("profile-dates/me/:fieldId/celebration")
  saveCelebrationConsent(@Req() request: Request, @Param("id") id: string, @Param("fieldId") fieldId: string, @Body() body: unknown) {
    return this.profileDates.saveCelebrationConsent(platformAccount(request).id, id, fieldId, body);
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

  @Get("member-since-sharing/me")
  memberSinceSharing(@Req() request: Request, @Param("id") id: string) {
    return this.profileDates.memberSinceSharing(platformAccount(request).id, id);
  }

  @Put("member-since-sharing/me")
  updateMemberSinceSharing(@Req() request: Request, @Param("id") id: string, @Body() body: unknown) {
    return this.profileDates.updateMemberSinceSharing(platformAccount(request).id, id, body);
  }

  @Get("members/:membershipId/profile")
  shared(@Req() request: Request, @Param("id") id: string, @Param("membershipId") membershipId: string) {
    return this.profileDates.shared(platformAccount(request).id, id, membershipId);
  }

  @Get("profile-view")
  ownProfileView(@Req() request: Request, @Param("id") id: string) {
    return this.profileDates.ownProfileView(platformAccount(request).id, id);
  }
}
