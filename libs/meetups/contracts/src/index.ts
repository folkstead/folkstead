import { z } from "zod";
import { memberSharingSchema, updateMemberSharingSchema } from "#contracts/community";
import {
  localStartSchema, meetupFields, meetupJoinFieldsSchema, meetupTransitionSchema, rsvpVersionSchema, versionSchema,
} from "#contracts/meetup";

export const meetupBallotMinOptions = 2;
export const meetupBallotMaxOptions = 3;
export const meetupBallotListLimit = 20;

export const meetupBallotStateSchema = z.enum(["open", "converted", "cancelled", "expired"]);

export const createMeetupBallotSchema = meetupFields
  .pick({ title: true, description: true, planningZone: true, durationMinutes: true, mode: true })
  .extend({
    options: z.array(z.strictObject({ localStart: localStartSchema, utcOffsetMinutes: meetupFields.shape.utcOffsetMinutes }))
      .min(meetupBallotMinOptions, "Offer at least two times.").max(meetupBallotMaxOptions, "Offer no more than three times."),
  });

export const meetupBallotVoteSchema = z.strictObject({
  optionIds: z.array(z.uuid()).max(meetupBallotMaxOptions)
    .refine((ids) => new Set(ids).size === ids.length, "Choose each time once."),
  expectedVersion: rsvpVersionSchema,
});

export const convertMeetupBallotSchema = meetupJoinFieldsSchema.extend({ optionId: z.uuid(), expectedVersion: versionSchema });
export const meetupBallotTransitionSchema = meetupTransitionSchema;

const optionSchema = z.strictObject({ id: z.uuid(), startAt: z.iso.datetime(), votable: z.boolean() });

const ballotFields = {
  id: z.uuid(),
  title: z.string(),
  mode: meetupFields.shape.mode,
  state: meetupBallotStateSchema,
  durationMinutes: z.int().positive(),
  planningZone: z.string(),
  organizerDisplayName: z.string().nullable(),
};

export const meetupBallotSummarySchema = z.strictObject({
  ...ballotFields,
  options: z.array(optionSchema).min(meetupBallotMinOptions).max(meetupBallotMaxOptions),
  ownOptionIds: z.array(z.uuid()).max(meetupBallotMaxOptions),
  canVote: z.boolean(),
});

export const meetupBallotListSchema = z.strictObject({
  items: z.array(meetupBallotSummarySchema).max(meetupBallotListLimit),
});

export const meetupBallotDetailSchema = z.strictObject({
  ...ballotFields,
  description: z.string(),
  version: versionSchema,
  meetupId: z.uuid().nullable(),
  // The total is present for the organizer only. Nobody receives who selected what.
  options: z.array(optionSchema.extend({ total: z.int().nonnegative().nullable() }))
    .min(meetupBallotMinOptions).max(meetupBallotMaxOptions),
  ownResponse: z.strictObject({ optionIds: z.array(z.uuid()).max(meetupBallotMaxOptions), version: rsvpVersionSchema }),
  canVote: z.boolean(),
  canConvert: z.boolean(),
  canCancel: z.boolean(),
});

export const meetupBallotWriteResultSchema = z.strictObject({ id: z.uuid(), meetupId: z.uuid().nullable() });

/** The member's own "Show my name on Meetups I'm attending" setting in one community. */
export const attendanceSharingSchema = memberSharingSchema;
export const updateAttendanceSharingSchema = updateMemberSharingSchema;

export type AttendanceSharing = z.infer<typeof attendanceSharingSchema>;
export type UpdateAttendanceSharing = z.infer<typeof updateAttendanceSharingSchema>;
export type CreateMeetupBallot = z.infer<typeof createMeetupBallotSchema>;
export type MeetupBallotVote = z.infer<typeof meetupBallotVoteSchema>;
export type ConvertMeetupBallot = z.infer<typeof convertMeetupBallotSchema>;
export type MeetupBallotTransition = z.infer<typeof meetupBallotTransitionSchema>;
export type MeetupBallotState = z.infer<typeof meetupBallotStateSchema>;
export type MeetupBallotSummary = z.infer<typeof meetupBallotSummarySchema>;
export type MeetupBallotList = z.infer<typeof meetupBallotListSchema>;
export type MeetupBallotDetail = z.infer<typeof meetupBallotDetailSchema>;
export type MeetupBallotWriteResult = z.infer<typeof meetupBallotWriteResultSchema>;
