import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import { createOperationHeader, createOperationSchema } from "#contracts/create-operation";
import { createMeetupSchema, meetupFields, versionSchema } from "#contracts/meetup";
import { platformAccount, SessionGuard, validation } from "#platform/api";
import { ActivityIdeasService } from "./activity-ideas.service.js";
import { fingerprint, MeetupsService } from "./meetups.service.js";

const createIdeaSchema = meetupFields.pick({ title: true, description: true });
const interestSchema = z.strictObject({ interested: z.boolean() });
const closeIdeaSchema = z.strictObject({ expectedVersion: versionSchema });
const volunteerSchema = closeIdeaSchema.extend({ volunteering: z.boolean() });
const proposalSchema = createMeetupSchema.safeExtend({ expectedVersion: versionSchema });

function operationKey(request: Request) {
  return validation(createOperationSchema, { operationKey: request.get(createOperationHeader) }).operationKey;
}

@Controller("api/communities/:id/activity-ideas")
@UseGuards(SessionGuard)
export class ActivityIdeasController {
  constructor(
    @Inject(ActivityIdeasService) private readonly ideas: ActivityIdeasService,
    @Inject(MeetupsService) private readonly meetups: MeetupsService,
  ) {}

  @Get()
  list(@Req() request: Request, @Param("id") communityId: string) {
    return this.ideas.list(platformAccount(request).id, communityId);
  }

  @Get(":ideaId")
  detail(@Req() request: Request, @Param("id") communityId: string, @Param("ideaId") id: string) {
    return this.ideas.detail(platformAccount(request).id, communityId, id);
  }

  @Post()
  create(@Req() request: Request, @Param("id") communityId: string, @Body() body: unknown) {
    const input = validation(createIdeaSchema, body);
    return this.ideas.create(platformAccount(request).id, communityId, operationKey(request), fingerprint(input), input);
  }

  @Put(":ideaId/interest")
  interest(@Req() request: Request, @Param("id") communityId: string, @Param("ideaId") id: string, @Body() body: unknown) {
    return this.ideas.interest(platformAccount(request).id, communityId, id, validation(interestSchema, body).interested);
  }

  @Put(":ideaId/volunteer")
  volunteer(@Req() request: Request, @Param("id") communityId: string, @Param("ideaId") id: string, @Body() body: unknown) {
    const { volunteering, expectedVersion } = validation(volunteerSchema, body);
    return this.ideas.volunteer(platformAccount(request).id, communityId, id, volunteering, expectedVersion);
  }

  @Post(":ideaId/close")
  @HttpCode(200)
  close(@Req() request: Request, @Param("id") communityId: string, @Param("ideaId") id: string, @Body() body: unknown) {
    return this.ideas.close(platformAccount(request).id, communityId, id, validation(closeIdeaSchema, body).expectedVersion);
  }

  @Post(":ideaId/proposal")
  propose(@Req() request: Request, @Param("id") communityId: string, @Param("ideaId") id: string, @Body() body: unknown) {
    const { expectedVersion, ...input } = validation(proposalSchema, body);
    return this.meetups.createFromIdea(platformAccount(request).id, communityId, id, operationKey(request), expectedVersion, input);
  }
}
