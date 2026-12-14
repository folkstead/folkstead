import { Body, Controller, Delete, Get, Header, HttpCode, Inject, Param, Patch, Post, Req, StreamableFile, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { createChatReportSchema } from "#contracts/chat-reports";
import { createOperationHeader, createOperationSchema } from "#contracts/create-operation";
import { meetupPhotoConsentHeader, removeMeetupPhotoSchema, updateMeetupPhotoUploadsSchema } from "#contracts/meetup-photo";
import { platformAccount, SessionGuard, validation } from "#platform/api";
import { MeetupPhotosService } from "./meetup-photos.service.js";

@Controller("api/communities/:id/meetups/:meetupId/photos")
@UseGuards(SessionGuard)
export class MeetupPhotosController {
  constructor(@Inject(MeetupPhotosService) private readonly photos: MeetupPhotosService) {}

  @Get()
  @Header("Cache-Control", "private, no-store")
  list(@Req() request: Request, @Param("id") id: string, @Param("meetupId") meetupId: string) {
    return this.photos.list(platformAccount(request).id, id, meetupId);
  }

  @Post()
  upload(@Req() request: Request, @Param("id") id: string, @Param("meetupId") meetupId: string, @Body() data: unknown) {
    const { operationKey } = validation(createOperationSchema, { operationKey: request.get(createOperationHeader) });
    return this.photos.upload(platformAccount(request).id, id, meetupId, operationKey, request.get(meetupPhotoConsentHeader) === "true", data);
  }

  @Get(":photoId/content")
  @Header("Cache-Control", "private, no-store")
  async content(@Req() request: Request, @Param("id") id: string, @Param("meetupId") meetupId: string, @Param("photoId") photoId: string) {
    return new StreamableFile(await this.photos.read(platformAccount(request).id, id, meetupId, photoId), { type: "image/webp" });
  }

  @Get(":photoId/report-preview")
  @Header("Cache-Control", "private, no-store")
  reportPreview(@Req() request: Request, @Param("id") id: string, @Param("meetupId") meetupId: string, @Param("photoId") photoId: string) {
    return this.photos.reportPreview(platformAccount(request).id, id, meetupId, photoId);
  }

  @Post(":photoId/reports")
  report(@Req() request: Request, @Param("id") id: string, @Param("meetupId") meetupId: string, @Param("photoId") photoId: string, @Body() body: unknown) {
    const { operationKey } = validation(createOperationSchema, { operationKey: request.get(createOperationHeader) });
    return this.photos.report(platformAccount(request).id, id, meetupId, photoId, operationKey, validation(createChatReportSchema, body));
  }

  @Patch("uploads")
  setUploads(@Req() request: Request, @Param("id") id: string, @Param("meetupId") meetupId: string, @Body() body: unknown) {
    const { open, expectedOpen } = validation(updateMeetupPhotoUploadsSchema, body);
    return this.photos.setUploads(platformAccount(request).id, id, meetupId, open, expectedOpen);
  }

  @Delete(":photoId")
  @HttpCode(204)
  async remove(@Req() request: Request, @Param("id") id: string, @Param("meetupId") meetupId: string, @Param("photoId") photoId: string, @Body() body: unknown) {
    const { reason } = validation(removeMeetupPhotoSchema, body ?? {});
    await this.photos.remove(platformAccount(request).id, id, meetupId, photoId, reason);
  }
}
