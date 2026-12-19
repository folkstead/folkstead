import { Body, Controller, Delete, Get, Header, HttpCode, Inject, Param, Patch, Post, Put, Query, Req, StreamableFile, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { BadRequestException } from "@nestjs/common";
import { createOperationHeader, createOperationSchema } from "#contracts/create-operation";
import { communityActivityReportSchema } from "#contracts/community";
import { memberReminderSchema, requestMemberReminderSchema } from "#contracts/member-reminders";
import { profilePhotoCropSchema } from "#contracts/profile-photo";
import { removeMembershipSchema, updateMemberAccessSchema, updateMemberRoleSchema } from "#members/contracts";
import { platformAccount, SessionGuard, validation } from "#platform/api";
import { MembersService } from "./members.service.js";
import { MemberRemindersService } from "./member-reminders.service.js";
import { ProfilePhotoService } from "./profile-photo.service.js";

function operationKey(request: Request) {
  return validation(createOperationSchema, { operationKey: request.get(createOperationHeader) }).operationKey;
}

@Controller("api/communities/:id/members")
@UseGuards(SessionGuard)
export class MembersController {
  constructor(
    @Inject(MembersService) private readonly members: MembersService,
    @Inject(ProfilePhotoService) private readonly photos: ProfilePhotoService,
    @Inject(MemberRemindersService) private readonly reminders: MemberRemindersService,
  ) {}

  @Get()
  list(@Req() request: Request, @Param("id") id: string) {
    return this.members.list(platformAccount(request).id, id);
  }

  @Get("choices")
  choices(@Req() request: Request, @Param("id") id: string) {
    return this.members.choices(platformAccount(request).id, id);
  }

  @Get("access")
  listAccess(@Req() request: Request, @Param("id") id: string) {
    return this.members.listAccess(platformAccount(request).id, id);
  }

  @Post("me/activity")
  @HttpCode(204)
  recordActivity(@Req() request: Request, @Param("id") id: string, @Body() body: unknown) {
    const { activityClaim } = validation(communityActivityReportSchema, body);
    this.members.recordActivity(platformAccount(request), id, activityClaim);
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

  @Patch(":membershipId/role")
  updateRole(@Req() request: Request, @Param("id") id: string, @Param("membershipId") membershipId: string, @Body() body: unknown) {
    return this.members.updateRole(platformAccount(request).id, id, membershipId, validation(updateMemberRoleSchema, body));
  }

  @Post(":membershipId/reminders")
  @HttpCode(204)
  sendReminder(@Req() request: Request, @Param("id") id: string, @Param("membershipId") membershipId: string, @Body() body: unknown) {
    this.reminders.request(platformAccount(request).id, id, membershipId, operationKey(request), validation(requestMemberReminderSchema, body));
  }

  @Delete("me/reminders/:reminderId")
  @HttpCode(204)
  dismissReminder(@Req() request: Request, @Param("id") id: string, @Param("reminderId") reminderId: string) {
    this.reminders.dismiss(platformAccount(request).id, id, validation(memberReminderSchema.shape.id, reminderId));
  }

  @Put("me/photo")
  setPhoto(@Req() request: Request, @Param("id") id: string, @Query() query: unknown, @Body() data: unknown) {
    const crop = profilePhotoCropSchema.safeParse(query);
    if (!crop.success) throw new BadRequestException({ code: "INVALID_PROFILE_PHOTO" });
    return this.photos.upload(platformAccount(request).id, id, operationKey(request), crop.data, data);
  }

  @Delete("me/photo")
  @HttpCode(204)
  async removePhoto(@Req() request: Request, @Param("id") id: string) {
    await this.photos.remove(platformAccount(request).id, id);
  }

  @Put(":membershipId/block")
  block(@Req() request: Request, @Param("id") id: string, @Param("membershipId") membershipId: string) {
    return this.members.setBlocked(platformAccount(request).id, id, membershipId, true);
  }

  @Delete(":membershipId/block")
  unblock(@Req() request: Request, @Param("id") id: string, @Param("membershipId") membershipId: string) {
    return this.members.setBlocked(platformAccount(request).id, id, membershipId, false);
  }

  @Delete(":membershipId")
  @HttpCode(204)
  async remove(@Req() request: Request, @Param("id") id: string, @Param("membershipId") membershipId: string, @Body() body: unknown) {
    await this.members.remove(platformAccount(request).id, id, membershipId, validation(removeMembershipSchema, body));
  }

  // Revalidate before reuse so a cached photo cannot bypass a membership change.
  @Get(":membershipId/photo")
  @Header("Cache-Control", "private, no-cache")
  async photo(@Req() request: Request, @Param("id") id: string, @Param("membershipId") membershipId: string) {
    return new StreamableFile(await this.photos.read(platformAccount(request).id, id, membershipId), { type: "image/webp" });
  }
}
