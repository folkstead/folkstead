import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Put, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { notificationEndpointSchema, notificationLimitSchema, notificationPreferencesUpdateSchema, notificationSubscriptionSchema } from "#contracts/notifications";
import { platformAccount, SessionGuard, validation } from "#platform/api";
import { NotificationPreferences } from "./notification-preferences.js";
import { PushDevices } from "./push-devices.js";

@Controller("api")
@UseGuards(SessionGuard)
export class NotificationsController {
  constructor(
    @Inject(NotificationPreferences) private readonly preferences: NotificationPreferences,
    @Inject(PushDevices) private readonly devices: PushDevices,
  ) {}

  @Get("notifications")
  settings(@Req() request: Request) {
    return { communities: this.preferences.list(platformAccount(request).id), deviceAlerts: this.devices.availability() };
  }

  @Get("notifications/key")
  key() { return this.devices.key(); }

  @Post("notifications/device/status")
  @HttpCode(200)
  deviceStatus(@Req() request: Request, @Body() body: unknown) {
    return this.devices.status(platformAccount(request), validation(notificationEndpointSchema, body).endpoint);
  }

  @Put("notifications/device")
  setDevice(@Req() request: Request, @Body() body: unknown) {
    return this.devices.save(platformAccount(request), validation(notificationSubscriptionSchema, body));
  }

  @Delete("notifications/device")
  removeDevice(@Req() request: Request, @Body() body: unknown) {
    return this.devices.off(platformAccount(request), validation(notificationEndpointSchema, body).endpoint);
  }

  @Get("communities/:id/notifications/preferences")
  community(@Req() request: Request, @Param("id") id: string) {
    return this.preferences.read(platformAccount(request).id, id);
  }

  @Put("communities/:id/notifications/preferences")
  setCommunity(@Req() request: Request, @Param("id") id: string, @Body() body: unknown) {
    return this.preferences.set(platformAccount(request).id, id, validation(notificationPreferencesUpdateSchema, body));
  }

  @Get("communities/:id/notifications/limit")
  limit(@Req() request: Request, @Param("id") id: string) {
    return this.preferences.limit(platformAccount(request).id, id);
  }

  @Put("communities/:id/notifications/limit")
  setLimit(@Req() request: Request, @Param("id") id: string, @Body() body: unknown) {
    return this.preferences.setLimit(platformAccount(request).id, id, validation(notificationLimitSchema, body).limit);
  }
}
