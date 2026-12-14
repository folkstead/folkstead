import { Body, Controller, Delete, Get, Header, HttpCode, Inject, NotFoundException, Param, Post, Put, Query, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { eq } from "drizzle-orm";
import { isNotificationId } from "#contracts/notification-path";
import { dailyCheckInSchema, notificationDeviceStatusInputSchema, notificationEndpointSchema, notificationFocusSchema, notificationLimitSchema, notificationLookupSchema, notificationPreferencesUpdateSchema, notificationSubscriptionSchema, notificationTestInputSchema, notificationTimingUpdateSchema } from "#contracts/notifications";
import { DATABASE, platformAccount, SessionGuard, validation } from "#platform/api";
import type { Database } from "#platform/api";
import { dailyCheckInOccurrence } from "../db/schema/notifications.js";
import { chatAlert, eligibleChatEvent } from "./chat-alert.js";
import { checkInCanDisplay, dailyCheckInAlert, eligibleDailyCheckIn } from "./daily-check-in.js";
import { eligibleQuickInvite, quickInviteAlert } from "./quick-invite-alert.js";
import { findMeetupAlert, meetupAlert } from "./meetup-alert-source.js";
import { directMessageAlert, eligibleDirectMessage } from "./direct-message-alert.js";
import { NotificationPreferences } from "./notification-preferences.js";
import { NotificationTools } from "./notification-tools.js";
import type { DeviceAccount } from "./push-devices.js";
import { PushDevices } from "./push-devices.js";
import { PushFocus } from "./push-focus.js";

@Controller("api")
@UseGuards(SessionGuard)
export class NotificationsController {
  constructor(
    @Inject(NotificationPreferences) private readonly preferences: NotificationPreferences,
    @Inject(PushDevices) private readonly devices: PushDevices,
    @Inject(PushFocus) private readonly focus: PushFocus,
    @Inject(DATABASE) private readonly db: Database,
    @Inject(NotificationTools) private readonly tools: NotificationTools,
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

  @Get("notifications/device/categories")
  categories(@Req() request: Request) {
    return this.devices.categories(platformAccount(request));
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
    const device = this.lookupDevice(account, deviceId, query, new Date(), 0);
    const source = device?.directMessages && isNotificationId(messageId) && eligibleDirectMessage(this.db, account.id, messageId);
    if (!source) throw new NotFoundException({ code: "NOTIFICATION_NOT_FOUND" });
    return directMessageAlert(source);
  }

  @Get("notifications/device/:deviceId/quick-invites/:eventId")
  quickInvite(@Req() request: Request, @Param("deviceId") deviceId: string, @Param("eventId") eventId: string, @Query() query: unknown) {
    const account = platformAccount(request);
    const now = new Date();
    const device = this.lookupDevice(account, deviceId, query, now);
    const source = device?.quickInvites && isNotificationId(eventId) && eligibleQuickInvite(this.db, account.id, eventId, device.id, now);
    if (!source) throw new NotFoundException({ code: "NOTIFICATION_NOT_FOUND" });
    return quickInviteAlert(source);
  }

  @Get("notifications/device/:deviceId/chat/:eventId")
  @Header("Cache-Control", "private, no-store")
  chat(@Req() request: Request, @Param("deviceId") deviceId: string, @Param("eventId") eventId: string, @Query() query: unknown) {
    const now = new Date();
    const device = this.lookupDevice(platformAccount(request), deviceId, query, now);
    const source = device && isNotificationId(eventId) && eligibleChatEvent(this.db, device, eventId, now);
    if (!device || !source || (device.intent !== "open" && this.focus.focused(source.event.deviceId, source.path, now))) {
      throw new NotFoundException({ code: "NOTIFICATION_NOT_FOUND" });
    }
    return chatAlert(source);
  }

  @Post("notifications/device/:deviceId/check-ins/:eventId")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  displayCheckIn(@Req() request: Request, @Param("deviceId") deviceId: string, @Param("eventId") eventId: string, @Query() query: unknown) {
    return this.checkInAlert(platformAccount(request), deviceId, eventId, query, true);
  }

  @Get("notifications/device/:deviceId/check-ins/:eventId")
  @Header("Cache-Control", "private, no-store")
  openCheckIn(@Req() request: Request, @Param("deviceId") deviceId: string, @Param("eventId") eventId: string, @Query() query: unknown) {
    return this.checkInAlert(platformAccount(request), deviceId, eventId, query, false);
  }

  private checkInAlert(account: DeviceAccount, deviceId: string, eventId: string, query: unknown, display: boolean) {
    return this.db.transaction((tx) => {
      const now = new Date();
      const device = this.lookupDevice(account, deviceId, query, now, undefined, true);
      const source = device && isNotificationId(eventId) && eligibleDailyCheckIn(tx, device, eventId, now);
      if (!source || !(display ? checkInCanDisplay(source.occurrence, now) : source.occurrence.displayed)) {
        throw new NotFoundException({ code: "NOTIFICATION_NOT_FOUND" });
      }
      // A provider retry can claim this occurrence's display only once.
      if (display) tx.update(dailyCheckInOccurrence).set({ displayed: true }).where(eq(dailyCheckInOccurrence.id, eventId)).run();
      return dailyCheckInAlert(source);
    }, { behavior: "immediate" });
  }

  @Get("notifications/device/:deviceId/meetups/:eventId")
  @Header("Cache-Control", "private, no-store")
  meetup(@Req() request: Request, @Param("deviceId") deviceId: string, @Param("eventId") eventId: string, @Query() query: unknown) {
    const now = new Date();
    const device = this.lookupDevice(platformAccount(request), deviceId, query, now);
    const source = device && isNotificationId(eventId) && findMeetupAlert(this.db, device, eventId, now);
    if (!source) throw new NotFoundException({ code: "NOTIFICATION_NOT_FOUND" });
    return meetupAlert(source);
  }

  private lookupDevice(account: DeviceAccount, deviceId: string, query: unknown, now: Date, legacyRevision?: number, matchTimeZone = false) {
    const { timingRevision = legacyRevision, timeZone, intent } = validation(notificationLookupSchema, query);
    const device = isNotificationId(deviceId) && this.devices.lookup(account, deviceId, now, timingRevision, timeZone);
    if (!device || (matchTimeZone && (!timeZone || timeZone !== device.timeZone))) return;
    return { ...device, intent };
  }

  @Post("communities/:id/notifications/prompt")
  @HttpCode(200)
  prompt(@Req() request: Request, @Param("id") id: string) {
    return this.tools.claimPrompt(platformAccount(request).id, id);
  }

  @Get("communities/:id/notifications/reachability")
  reachability(@Req() request: Request, @Param("id") id: string) {
    return this.tools.reachability(platformAccount(request).id, id);
  }

  @Post("communities/:id/notifications/test")
  @HttpCode(200)
  queueTest(@Req() request: Request, @Param("id") id: string, @Body() body: unknown) {
    return this.tools.queueTest(platformAccount(request).id, id, validation(notificationTestInputSchema, body).memberId);
  }

  @Get("notifications/device/:deviceId/tests/:testId")
  @Header("Cache-Control", "private, no-store")
  testDestination(@Req() request: Request, @Param("deviceId") deviceId: string, @Param("testId") testId: string, @Query() query: unknown) {
    return this.testAlert(request, deviceId, testId, query, false);
  }

  @Post("notifications/device/:deviceId/tests/:testId")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  displayTest(@Req() request: Request, @Param("deviceId") deviceId: string, @Param("testId") testId: string, @Query() query: unknown) {
    return this.testAlert(request, deviceId, testId, query, true);
  }

  private testAlert(request: Request, deviceId: string, testId: string, query: unknown, display: boolean) {
    const { timingRevision, timeZone } = validation(notificationLookupSchema, query);
    if (!isNotificationId(deviceId) || !isNotificationId(testId)) throw new NotFoundException({ code: "NOTIFICATION_NOT_FOUND" });
    return this.tools.testAlert(platformAccount(request), deviceId, testId, display, timingRevision, timeZone);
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

  @Get("communities/:id/notifications/check-ins")
  checkIn(@Req() request: Request, @Param("id") id: string) {
    return this.preferences.checkIn(platformAccount(request).id, id);
  }

  @Put("communities/:id/notifications/check-ins")
  setCheckIn(@Req() request: Request, @Param("id") id: string, @Body() body: unknown) {
    return this.preferences.setCheckIn(platformAccount(request).id, id, validation(dailyCheckInSchema, body));
  }
}
