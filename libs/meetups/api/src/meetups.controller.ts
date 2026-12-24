import { Body, Controller, Get, HttpCode, Inject, Param, Patch, Post, Put, Query, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { createOperationHeader, createOperationSchema } from "#contracts/create-operation";
import {
  applyMeetupSeriesEditSchema, changeMeetupWelcomeSchema, createMeetupSchema, createMeetupSeriesSchema, meetupCancellationSchema, meetupListQuerySchema, meetupNoticeDismissalSchema, meetupRsvpSchema, meetupSeriesEditSchema, meetupSeriesProposalSchema, meetupTransitionSchema, saveMeetupFeedbackSchema, saveMeetupTimeSuggestionSchema, updateMeetupSchema,
} from "#contracts/meetup";
import type { MeetupSeriesProposal } from "#contracts/meetup";
import { platformAccount, SessionGuard, validation } from "#platform/api";
import { MeetupsService } from "./meetups.service.js";

function operationKey(request: Request) {
  return validation(createOperationSchema, { operationKey: request.get(createOperationHeader) }).operationKey;
}

/** The position is left out unless monthly, so saved daily and weekly retry fingerprints still match. */
function seriesRepeat(frequency: MeetupSeriesProposal["frequency"], monthlyPosition: MeetupSeriesProposal["monthlyPosition"], endDate: string | null) {
  return { frequency, endDate, ...(monthlyPosition === undefined ? {} : { monthlyPosition }) };
}

@Controller("api/communities/:id/meetups")
@UseGuards(SessionGuard)
export class MeetupsController {
  constructor(@Inject(MeetupsService) private readonly meetups: MeetupsService) {}

  @Get()
  list(@Req() request: Request, @Param("id") id: string, @Query() query: unknown) {
    return this.meetups.list(platformAccount(request).id, id, validation(meetupListQuerySchema, query));
  }

  @Post()
  create(@Req() request: Request, @Param("id") id: string, @Body() body: unknown) {
    return this.meetups.create(platformAccount(request).id, id, operationKey(request), validation(createMeetupSchema, body));
  }

  @Post("series/preview")
  @HttpCode(200)
  seriesProposalPreview(@Req() request: Request, @Param("id") id: string, @Body() body: unknown) {
    const { frequency, monthlyPosition, endDate, ...input } = validation(meetupSeriesProposalSchema, body);
    return this.meetups.seriesProposalPreview(platformAccount(request).id, id, input, seriesRepeat(frequency, monthlyPosition, endDate));
  }

  @Post("series")
  createSeries(@Req() request: Request, @Param("id") id: string, @Body() body: unknown) {
    const { revision, frequency, monthlyPosition, endDate, ...input } = validation(createMeetupSeriesSchema, body);
    const repeat = seriesRepeat(frequency, monthlyPosition, endDate);
    return this.meetups.createSeries(platformAccount(request).id, id, operationKey(request), input, repeat, revision);
  }

  @Get(":meetupId")
  detail(@Req() request: Request, @Param("id") id: string, @Param("meetupId") meetupId: string) {
    return this.meetups.detail(platformAccount(request).id, id, meetupId);
  }

  @Get("series/:seriesId")
  seriesDates(@Req() request: Request, @Param("id") id: string, @Param("seriesId") seriesId: string) {
    return this.meetups.seriesDates(platformAccount(request).id, id, seriesId);
  }

  @Get(":meetupId/cancel-preview")
  cancellationPreview(@Req() request: Request, @Param("id") id: string, @Param("meetupId") meetupId: string) {
    return this.meetups.cancellationPreview(platformAccount(request).id, id, meetupId);
  }

  @Patch(":meetupId")
  edit(@Req() request: Request, @Param("id") id: string, @Param("meetupId") meetupId: string, @Body() body: unknown) {
    return this.meetups.change(platformAccount(request).id, id, meetupId, operationKey(request), {
      action: "edit", input: validation(updateMeetupSchema, body),
    });
  }

  @Post(":meetupId/edit-preview")
  @HttpCode(200)
  seriesEditPreview(@Req() request: Request, @Param("id") id: string, @Param("meetupId") meetupId: string, @Body() body: unknown) {
    return this.meetups.seriesEditPreview(platformAccount(request).id, id, meetupId, validation(meetupSeriesEditSchema, body));
  }

  @Patch(":meetupId/series-edit")
  seriesEdit(@Req() request: Request, @Param("id") id: string, @Param("meetupId") meetupId: string, @Body() body: unknown) {
    return this.meetups.change(platformAccount(request).id, id, meetupId, operationKey(request), {
      action: "series-edit", input: validation(applyMeetupSeriesEditSchema, body),
    });
  }

  @Post(":meetupId/confirm")
  @HttpCode(200)
  confirm(@Req() request: Request, @Param("id") id: string, @Param("meetupId") meetupId: string, @Body() body: unknown) {
    return this.meetups.change(platformAccount(request).id, id, meetupId, operationKey(request), {
      action: "confirm", input: validation(meetupTransitionSchema, body),
    });
  }

  @Post(":meetupId/cancel")
  @HttpCode(200)
  cancel(@Req() request: Request, @Param("id") id: string, @Param("meetupId") meetupId: string, @Body() body: unknown) {
    return this.meetups.change(platformAccount(request).id, id, meetupId, operationKey(request), {
      action: "cancel", input: validation(meetupCancellationSchema, body),
    });
  }

  @Get(":meetupId/dashboard-reply/:claim")
  dashboardReply(@Req() request: Request, @Param("id") id: string, @Param("meetupId") meetupId: string, @Param("claim") claim: string) {
    const account = platformAccount(request);
    return this.meetups.dashboardReply(account.id, id, meetupId, { sessionId: account.sessionId, claim });
  }

  @Put(":meetupId/dashboard-reply/:claim")
  answerProposal(@Req() request: Request, @Param("id") id: string, @Param("meetupId") meetupId: string, @Param("claim") claim: string, @Body() body: unknown) {
    const account = platformAccount(request);
    return this.meetups.change(account.id, id, meetupId, operationKey(request), {
      action: "rsvp", input: validation(meetupRsvpSchema, body),
    }, { sessionId: account.sessionId, claim });
  }

  @Put(":meetupId/rsvp")
  rsvp(@Req() request: Request, @Param("id") id: string, @Param("meetupId") meetupId: string, @Body() body: unknown) {
    return this.meetups.change(platformAccount(request).id, id, meetupId, operationKey(request), {
      action: "rsvp", input: validation(meetupRsvpSchema, body),
    });
  }

  @Put(":meetupId/feedback")
  saveFeedback(@Req() request: Request, @Param("id") id: string, @Param("meetupId") meetupId: string, @Body() body: unknown) {
    return this.meetups.saveFeedback(platformAccount(request).id, id, meetupId, operationKey(request), validation(saveMeetupFeedbackSchema, body));
  }

  @Put(":meetupId/time-suggestion")
  saveTimeSuggestion(@Req() request: Request, @Param("id") id: string, @Param("meetupId") meetupId: string, @Body() body: unknown) {
    return this.meetups.saveTimeSuggestion(platformAccount(request).id, id, meetupId, operationKey(request), validation(saveMeetupTimeSuggestionSchema, body));
  }

  @Put(":meetupId/welcome")
  updateWelcome(@Req() request: Request, @Param("id") id: string, @Param("meetupId") meetupId: string, @Body() body: unknown) {
    return this.meetups.updateWelcome(platformAccount(request).id, id, meetupId, operationKey(request), validation(changeMeetupWelcomeSchema, body));
  }

  @Put(":meetupId/change-notice/dismiss")
  @HttpCode(204)
  dismissNotice(@Req() request: Request, @Param("id") id: string, @Param("meetupId") meetupId: string, @Body() body: unknown) {
    const { version } = validation(meetupNoticeDismissalSchema, body);
    return this.meetups.dismissNotice(platformAccount(request).id, id, meetupId, version);
  }
}
