import { Body, Controller, Get, HttpCode, Inject, Param, Patch, Post, Put, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { createOperationHeader, createOperationSchema } from "#contracts/create-operation";
import { cancelQuickInviteSchema, createQuickInviteSchema, quickInviteInterestSchema, updateQuickInviteSchema } from "#contracts/quick-invite";
import { platformAccount, SessionGuard, validation } from "#platform/api";
import { QuickInvitesService } from "./quick-invites.service.js";

function key(request: Request) {
  return validation(createOperationSchema, { operationKey: request.get(createOperationHeader) }).operationKey;
}

@Controller("api/communities/:id/meetups/quick-invites")
@UseGuards(SessionGuard)
export class QuickInvitesController {
  constructor(@Inject(QuickInvitesService) private readonly invites: QuickInvitesService) {}

  @Get()
  list(@Req() request: Request, @Param("id") id: string) {
    return this.invites.list(platformAccount(request).id, id);
  }

  @Post()
  create(@Req() request: Request, @Param("id") id: string, @Body() body: unknown) {
    return this.invites.create(platformAccount(request).id, id, key(request), validation(createQuickInviteSchema, body));
  }

  @Get(":inviteId")
  detail(@Req() request: Request, @Param("id") id: string, @Param("inviteId") inviteId: string) {
    return this.invites.detail(platformAccount(request).id, id, inviteId);
  }

  @Patch(":inviteId")
  edit(@Req() request: Request, @Param("id") id: string, @Param("inviteId") inviteId: string, @Body() body: unknown) {
    return this.invites.change(platformAccount(request).id, id, inviteId, key(request), { action: "edit", input: validation(updateQuickInviteSchema, body) });
  }

  @Post(":inviteId/cancel")
  @HttpCode(200)
  cancel(@Req() request: Request, @Param("id") id: string, @Param("inviteId") inviteId: string, @Body() body: unknown) {
    return this.invites.change(platformAccount(request).id, id, inviteId, key(request), { action: "cancel", input: validation(cancelQuickInviteSchema, body) });
  }

  @Put(":inviteId/interest")
  interest(@Req() request: Request, @Param("id") id: string, @Param("inviteId") inviteId: string, @Body() body: unknown) {
    return this.invites.change(platformAccount(request).id, id, inviteId, key(request), { action: "interest", input: validation(quickInviteInterestSchema, body) });
  }
}
