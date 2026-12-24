import { Body, Controller, Get, Head, Header, HttpCode, Inject, Param, Patch, Post, Put, Req, Res, StreamableFile, UseGuards } from "@nestjs/common";
import type { OnModuleDestroy } from "@nestjs/common";
import type { Request, Response } from "express";
import { createCommunitySchema, expectedCommunityLogoVersionHeader, expectedCommunityLogoVersionSchema, updateAdminPermissionSchema, updateChatHistorySchema, updateCommunityAppearanceSchema, updateCommunityDetailsSchema, updateCommunityTimeZoneSchema } from "#contracts/community";
import { createOperationHeader, createOperationSchema } from "#contracts/create-operation";
import { updateNavigationSchema } from "#contracts/areas";
import { updateFeatureSchema } from "#contracts/features";
import { updateEmailPolicySchema } from "#contracts/community";
import { updateDisplayNameSchema } from "#contracts/community";
import type { CommunityLiveEvent } from "#contracts/community-live";
import { communityLiveTopicSchema } from "#contracts/community-live";
import { streamWakeups } from "#messaging/api";
import { LogoService } from "./logo.service.js";
import { AUTH, CommunityWakeups, DATABASE, MembershipGuard, platformAccount, SessionGuard, validation } from "#platform/api";
import type { Database, SessionAuth } from "#platform/api";
import { CommunitiesService } from "./communities.service.js";
import { CommunityAreasService } from "./community-areas.service.js";

@Controller("api")
@UseGuards(SessionGuard)
export class CommunitiesController implements OnModuleDestroy {
  private readonly closeStreams = new Set<() => void>();

  constructor(
    @Inject(CommunitiesService) private readonly communities: CommunitiesService,
    @Inject(LogoService) private readonly logo: LogoService,
    @Inject(CommunityAreasService) private readonly areas: CommunityAreasService,
    @Inject(MembershipGuard) private readonly memberships: MembershipGuard,
    @Inject(CommunityWakeups) private readonly wakeups: CommunityWakeups,
    @Inject(AUTH) private readonly auth: SessionAuth,
    @Inject(DATABASE) private readonly db: Database,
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

  @Post("me/communities/:id/switching-prompt")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  claimSwitchingPrompt(@Req() request: Request, @Param("id") id: string) {
    return this.communities.claimSwitchingPrompt(platformAccount(request).id, id);
  }

  @Get("me/communities/overview")
  @Header("Cache-Control", "no-store")
  overview(@Req() request: Request) {
    return this.areas.overview(platformAccount(request).id);
  }

  @Get("me/communities/dashboard")
  dashboard(@Req() request: Request) {
    const { id, sessionId } = platformAccount(request);
    return this.areas.dashboard(id, sessionId);
  }

  @Get("communities/:id/home")
  @Header("Cache-Control", "no-store")
  home(@Req() request: Request, @Param("id") id: string) {
    return this.areas.home(platformAccount(request).id, id);
  }

  @Head("communities/:id/events")
  @HttpCode(204)
  eventsHead(@Req() request: Request, @Param("id") id: string) {
    this.memberships.require(platformAccount(request).id, id);
  }

  // One stream per open community page, whichever areas are on. Its events name only a topic, so a change the member may
  // not see is never identified to them.
  @Get("communities/:id/events")
  events(@Req() request: Request, @Res() response: Response, @Param("id") id: string) {
    const accountId = platformAccount(request).id;
    const { membership: member } = this.memberships.require(accountId, id);
    streamWakeups({
      request, response, auth: this.auth, db: this.db, accountId, streams: this.closeStreams,
      authorize: () => {
        if (this.memberships.require(accountId, id).membership.id !== member.id) throw new Error("Membership changed");
      },
      head: () => 0,
      subscribe: (wake) => this.wakeups.subscribe(id, member.id, wake),
      data: (_head, topic): CommunityLiveEvent => ({ topic: communityLiveTopicSchema.nullable().parse(topic) }),
    });
  }

  @Post("communities")
  create(@Req() request: Request, @Body() body: unknown) {
    const { operationKey } = validation(createOperationSchema, { operationKey: request.get(createOperationHeader) });
    return this.communities.create(platformAccount(request).id, operationKey, validation(createCommunitySchema, body));
  }

  @Put("communities/:id/display-name/me")
  updateDisplayName(@Req() request: Request, @Param("id") id: string, @Body() body: unknown) {
    return this.communities.updateDisplayName(platformAccount(request).id, id, validation(updateDisplayNameSchema, body));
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
    return this.communities.view(platformAccount(request), slug);
  }

  onModuleDestroy() {
    for (const close of [...this.closeStreams]) close();
  }
}
