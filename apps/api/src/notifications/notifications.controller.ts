import { Body, Controller, Delete, Get, HttpCode, Inject, NotFoundException, Param, Post, Put, Query, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { isNotificationId } from "#contracts/notification-path";
import { notificationDeviceStatusInputSchema, notificationEndpointSchema, notificationFocusSchema, notificationLimitSchema, notificationLookupSchema, notificationPreferencesUpdateSchema, notificationSubscriptionSchema, notificationTimingUpdateSchema } from "#contracts/notifications";
import { DATABASE, platformAccount, SessionGuard, validation } from "#platform/api";
import type { Database } from "#platform/api";
import { directMessageAlert, eligibleDirectMessage } from "./direct-message-alert.js";
import { NotificationPreferences } from "./notification-preferences.js";
import { PushDevices } from "./push-devices.js";
import { PushFocus } from "./push-focus.js";
import { quietHoursAt, timingSuppresses } from "./push-timing.js";

@Controller("api")
@UseGuards(SessionGuard)
export class NotificationsController {
  constructor(
    @Inject(NotificationPreferences) private readonly preferences: NotificationPreferences,
    @Inject(PushDevices) private readonly devices: PushDevices,
    @Inject(PushFocus) private readonly focus: PushFocus,
    @Inject(DATABASE) private readonly db: Database,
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
    const { endpoint, timeZone } = validation(notificationDeviceStatusInputSchema, body);
    return this.devices.status(platformAccount(request), endpoint, timeZone);
  }

  @Put("notifications/device")
  setDevice(@Req() request: Request, @Body() body: unknown) {
    return this.devices.save(platformAccount(request), validation(notificationSubscriptionSchema, body));
  }

  @Put("notifications/device/timing")
  setTiming(@Req() request: Request, @Body() body: unknown) {
    return this.devices.setTiming(platformAccount(request), validation(notificationTimingUpdateSchema, body));
  }

  @Delete("notifications/device")
  removeDevice(@Req() request: Request, @Body() body: unknown) {
    return this.devices.off(platformAccount(request), validation(notificationEndpointSchema, body).endpoint);
  }

  @Post("notifications/device/focus")
  @HttpCode(204)
  reportFocus(@Req() request: Request, @Body() body: unknown) {
    const { endpoint, tabId, path, revision } = validation(notificationFocusSchema, body);
    const device = this.devices.activeDevice(platformAccount(request), { endpoint });
    if (device) this.focus.update(device.id, tabId, revision, path);
  }

  @Get("notifications/device/:deviceId/messages/:messageId")
  message(@Req() request: Request, @Param("deviceId") deviceId: string, @Param("messageId") messageId: string, @Query() query: unknown) {
    const account = platformAccount(request);
    const { timingRevision = 0, timeZone } = validation(notificationLookupSchema, query);
    const now = new Date();
    const device = isNotificationId(deviceId) && this.devices.activeDevice(account, { id: deviceId }, now);
    const eligible = device && device.timingRevision === timingRevision && !timingSuppresses(device, now)
      && (!timeZone || timeZone === device.timeZone || !quietHoursAt(device, now, timeZone));
    const source = eligible && isNotificationId(messageId) && eligibleDirectMessage(this.db, account.id, messageId);
    if (!source) throw new NotFoundException({ code: "NOTIFICATION_NOT_FOUND" });
    return directMessageAlert(source);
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
