import { Body, Controller, Get, Header, HttpCode, Inject, Param, Patch, Post, Put, Req, StreamableFile, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { createCommunitySchema, expectedCommunityLogoVersionHeader, expectedCommunityLogoVersionSchema, updateAdminPermissionSchema, updateChatHistorySchema, updateCommunityAppearanceSchema, updateCommunityDetailsSchema, updateCommunityTimeZoneSchema } from "#contracts/community";
import { createOperationHeader, createOperationSchema } from "#contracts/create-operation";
import { updateNavigationSchema } from "#contracts/areas";
import { updateFeatureSchema } from "#contracts/features";
import { updateEmailPolicySchema } from "#contracts/community";
import { LogoService } from "./logo.service.js";
import { platformAccount, SessionGuard, validation } from "#platform/api";
import { CommunitiesService } from "./communities.service.js";
import { CommunityAreasService } from "./community-areas.service.js";

@Controller("api")
@UseGuards(SessionGuard)
export class CommunitiesController {
  constructor(
    @Inject(CommunitiesService) private readonly communities: CommunitiesService,
    @Inject(LogoService) private readonly logo: LogoService,
    @Inject(CommunityAreasService) private readonly areas: CommunityAreasService,
  ) {}

  @Get("communities/:id/logo")
  async readLogo(@Req() request: Request, @Param("id") id: string) {
    const data = await this.logo.read(platformAccount(request).id, id);
    return new StreamableFile(data, { type: "image/webp" });
  }

  @Put("communities/:id/logo")
  @HttpCode(204)
  uploadLogo(@Req() request: Request, @Param("id") id: string, @Body() data: unknown) {
    const expected = validation(expectedCommunityLogoVersionSchema.optional(), request.get(expectedCommunityLogoVersionHeader));
    return this.logo.upload(platformAccount(request).id, id, data, request.get("content-type"), expected);
  }

  @Get("me/communities")
  list(@Req() request: Request) {
    return this.communities.list(platformAccount(request).id);
  }

  @Get("me/communities/unread")
  unreadTotals(@Req() request: Request) {
    return this.areas.unreadTotals(platformAccount(request).id);
  }

  @Get("me/communities/dashboard")
  dashboard(@Req() request: Request) {
    return this.areas.dashboard(platformAccount(request).id);
  }

  @Get("communities/:id/home")
  @Header("Cache-Control", "no-store")
  home(@Req() request: Request, @Param("id") id: string) {
    return this.areas.home(platformAccount(request).id, id);
  }

  @Post("communities")
  create(@Req() request: Request, @Body() body: unknown) {
    const { operationKey } = validation(createOperationSchema, { operationKey: request.get(createOperationHeader) });
    return this.communities.create(platformAccount(request).id, operationKey, validation(createCommunitySchema, body));
  }

  @Get("communities/:id/settings/admin-permissions")
  adminPermissions(@Req() request: Request, @Param("id") id: string) {
    return this.communities.adminPermissions(platformAccount(request).id, id);
  }

  @Patch("communities/:id/settings/admin-permissions")
  updateAdminPermission(@Req() request: Request, @Param("id") id: string, @Body() body: unknown) {
    return this.communities.updateAdminPermission(platformAccount(request).id, id, validation(updateAdminPermissionSchema, body));
  }

  @Patch("communities/:id/settings/details")
  updateDetails(@Req() request: Request, @Param("id") id: string, @Body() body: unknown) {
    return this.communities.updateDetails(platformAccount(request).id, id, validation(updateCommunityDetailsSchema, body));
  }

  @Patch("communities/:id/settings/appearance")
  updateAppearance(@Req() request: Request, @Param("id") id: string, @Body() body: unknown) {
    return this.communities.updateAppearance(platformAccount(request).id, id, validation(updateCommunityAppearanceSchema, body));
  }

  @Patch("communities/:id/settings/navigation")
  updateNavigation(@Req() request: Request, @Param("id") id: string, @Body() body: unknown) {
    return this.communities.updateNavigation(platformAccount(request).id, id, validation(updateNavigationSchema, body));
  }

  @Patch("communities/:id/settings/time-zone")
  updateTimeZone(@Req() request: Request, @Param("id") id: string, @Body() body: unknown) {
    return this.communities.updateTimeZone(platformAccount(request).id, id, validation(updateCommunityTimeZoneSchema, body));
  }

  @Get("communities/:id/settings/chat-history")
  chatHistory(@Req() request: Request, @Param("id") id: string) {
    return this.communities.chatHistory(platformAccount(request).id, id);
  }

  @Patch("communities/:id/settings/chat-history")
  updateChatHistory(@Req() request: Request, @Param("id") id: string, @Body() body: unknown) {
    return this.communities.updateChatHistory(platformAccount(request).id, id, validation(updateChatHistorySchema, body));
  }

  @Get("communities/:id/settings/email-policy")
  emailPolicy(@Req() request: Request, @Param("id") id: string) {
    return { emailPolicy: this.communities.emailPolicy(platformAccount(request).id, id) };
  }

  @Patch("communities/:id/settings/email-policy")
  updateEmailPolicy(@Req() request: Request, @Param("id") id: string, @Body() body: unknown) {
    const { emailPolicy, expectedPolicy } = validation(updateEmailPolicySchema, body);
    return { emailPolicy: this.communities.updateEmailPolicy(platformAccount(request).id, id, emailPolicy, expectedPolicy) };
  }

  @Get("communities/:id/features")
  features(@Req() request: Request, @Param("id") id: string) {
    return this.communities.features(platformAccount(request).id, id);
  }

  @Patch("communities/:id/features/:featureId")
  updateFeature(@Req() request: Request, @Param("id") id: string, @Param("featureId") featureId: string, @Body() body: unknown) {
    return this.communities.updateFeature(platformAccount(request).id, id, featureId, validation(updateFeatureSchema, body));
  }

  @Get("communities/:slug")
  summary(@Req() request: Request, @Param("slug") slug: string) {
    return this.communities.summary(platformAccount(request).id, slug);
  }
}
