import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { createOperationHeader, createOperationSchema } from "../../../../libs/contracts/src/create-operation.js";
import {
  convertMeetupBallotSchema, createMeetupBallotSchema, meetupBallotTransitionSchema, meetupBallotVoteSchema,
} from "../../../../libs/contracts/src/meetup-ballot.js";
import { platformAccount, SessionGuard } from "../auth/session.guard.js";
import { validation } from "../validation.js";
import { MeetupBallotsService } from "./meetup-ballots.service.js";

function operationKey(request: Request) {
  return validation(createOperationSchema, { operationKey: request.get(createOperationHeader) }).operationKey;
}

@Controller("api/communities/:id/meetup-ballots")
@UseGuards(SessionGuard)
export class MeetupBallotsController {
  constructor(@Inject(MeetupBallotsService) private readonly ballots: MeetupBallotsService) {}

  @Get()
  list(@Req() request: Request, @Param("id") id: string) {
    return this.ballots.list(platformAccount(request).id, id);
  }

  @Post()
  create(@Req() request: Request, @Param("id") id: string, @Body() body: unknown) {
    return this.ballots.create(platformAccount(request).id, id, operationKey(request), validation(createMeetupBallotSchema, body));
  }

  @Get(":ballotId")
  detail(@Req() request: Request, @Param("id") id: string, @Param("ballotId") ballotId: string) {
    return this.ballots.detail(platformAccount(request).id, id, ballotId);
  }

  @Put(":ballotId/response")
  vote(@Req() request: Request, @Param("id") id: string, @Param("ballotId") ballotId: string, @Body() body: unknown) {
    return this.ballots.change(platformAccount(request).id, id, ballotId, operationKey(request), {
      action: "vote", input: validation(meetupBallotVoteSchema, body),
    });
  }

  @Post(":ballotId/convert")
  @HttpCode(200)
  convert(@Req() request: Request, @Param("id") id: string, @Param("ballotId") ballotId: string, @Body() body: unknown) {
    return this.ballots.change(platformAccount(request).id, id, ballotId, operationKey(request), {
      action: "convert", input: validation(convertMeetupBallotSchema, body),
    });
  }

  @Post(":ballotId/cancel")
  @HttpCode(200)
  cancel(@Req() request: Request, @Param("id") id: string, @Param("ballotId") ballotId: string, @Body() body: unknown) {
    return this.ballots.change(platformAccount(request).id, id, ballotId, operationKey(request), {
      action: "cancel", input: validation(meetupBallotTransitionSchema, body),
    });
  }
}
