import { z } from "zod";
import { activityIdeaLinkSchema, activityIdeaPrioritySchema } from "./activity-idea.js";
import { quickInvitePreviewSchema } from "./quick-invite.js";

export const meetupModeSchema = z.enum(["in-person", "online", "hybrid"]);
export const meetupParticipationModeSchema = z.enum(["in-person", "online"]);
export const meetupAnswerSchema = z.enum(["yes", "maybe", "no"]);
export const meetupDeclineReasonSchema = z.enum(["time", "place", "not-this-time"]);
export const meetupViewSchema = z.enum(["upcoming", "past"]);

export const localStartSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/, "Enter a date and time.");
const planningZoneSchema = z.string().trim().max(100).regex(/^[A-Za-z][A-Za-z0-9_+/\-]*$/, "Enter an IANA time zone.");
export const versionSchema = z.int().positive();
export const rsvpVersionSchema = z.int().nonnegative();
export const durationSchema = z.int().min(1).max(24 * 60);
export const arrivalNoteMaxLength = 1_000;
export const meetupFeedbackMaxLength = 2_000;

const decimalInteger = z.string().regex(/^(0|[1-9]\d{0,14})$/).transform(Number);
const projectedDateParts = z.tuple([z.literal("series"), z.uuid(), decimalInteger, decimalInteger, decimalInteger.pipe(durationSchema)]);

/** A projected date identifies the ordinal and the schedule the member reviewed. Saved dates use ordinary UUIDs. */
export function parseProjectedMeetupDate(target: string) {
  if (!target.startsWith("series:") || target.length > 90) return undefined;
  const parts = projectedDateParts.safeParse(target.split(":"));
  if (!parts.success) return undefined;
  const [, seriesId, ordinal, start, durationMinutes] = parts.data;
  return { seriesId, ordinal, startAt: new Date(start), durationMinutes };
}

export const meetupActionTargetSchema = z.uuid().or(z.string().refine((value) => parseProjectedMeetupDate(value) !== undefined));

export const meetupFields = z.object({
  title: z.string().trim().min(1, "Enter a title.").max(120),
  description: z.string().trim().max(3_000).default(""),
  localStart: localStartSchema,
  planningZone: planningZoneSchema,
  utcOffsetMinutes: z.int().min(-24 * 60).max(24 * 60),
  durationMinutes: durationSchema,
  mode: meetupModeSchema,
  location: z.string().trim().max(300).default(""),
  meetingUrl: z.string().trim().max(2_048).default(""),
  /** Plain text telling members how to find the group. In-person and hybrid Meetups only. */
  arrivalNote: z.string().trim().max(arrivalNoteMaxLength).default(""),
}).strict();

type JoinDetails = Pick<z.infer<typeof meetupFields>, "mode" | "location" | "meetingUrl"> & { arrivalNote?: string };

function validateMeetupDetails(details: JoinDetails, ctx: z.RefinementCtx) {
  if (details.mode !== "online" && !details.location) {
    ctx.addIssue({ code: "custom", path: ["location"], message: "Enter a physical location." });
  }
  if (details.mode !== "in-person") {
    const url = URL.canParse(details.meetingUrl) ? new URL(details.meetingUrl) : null;
    if (!url || !/^https:\/\//i.test(details.meetingUrl) || url.username || url.password) {
      ctx.addIssue({ code: "custom", path: ["meetingUrl"], message: "Enter an HTTPS meeting link without credentials." });
    }
  }
  if (details.mode === "online" && details.location) {
    ctx.addIssue({ code: "custom", path: ["location"], message: "Remove the physical location for an online meetup." });
  }
  if (details.mode === "online" && details.arrivalNote) {
    ctx.addIssue({ code: "custom", path: ["arrivalNote"], message: "Remove the arrival note for an online meetup." });
  }
  if (details.mode === "in-person" && details.meetingUrl) {
    ctx.addIssue({ code: "custom", path: ["meetingUrl"], message: "Remove the meeting link for an in-person meetup." });
  }
}

export const meetupJoinFieldsSchema = meetupFields.pick({ location: true, meetingUrl: true });
export const meetupJoinDetailsSchema = meetupFields.pick({ mode: true, location: true, meetingUrl: true }).superRefine(validateMeetupDetails);
export const createMeetupSchema = meetupFields.superRefine(validateMeetupDetails);
export const meetupSeriesFrequencySchema = z.enum(["daily", "weekly", "monthly"]);
/** Which weekday of the month a monthly series repeats on; -1 is the last. */
export const meetupMonthlyPositionSchema = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(-1)]);
/** The positions a monthly rule can take from this local date. A fifth weekday can only be the last. */
export function meetupMonthlyPositions(localStart: string): MeetupMonthlyPosition[] {
  const day = localStart.slice(0, 10);
  if (!z.iso.date().safeParse(day).success) return [];
  const date = new Date(day + "T00:00Z");
  const month = date.getUTCMonth();
  const numbered = meetupMonthlyPositionSchema.safeParse(Math.ceil(date.getUTCDate() / 7));
  date.setUTCDate(date.getUTCDate() + 7);
  const last: MeetupMonthlyPosition[] = date.getUTCMonth() === month ? [] : [-1];
  return numbered.success ? [numbered.data, ...last] : last;
}
const seriesEndDateSchema = z.iso.date({ error: ({ input }) => input === "" ? "Enter an end date." : "Enter a valid end date." });
export const meetupSeriesProposalSchema = createMeetupSchema.safeExtend({
  frequency: meetupSeriesFrequencySchema,
  /** Required for monthly, where it must fit the first date. The weekday is the first date's. */
  monthlyPosition: meetupMonthlyPositionSchema.optional(),
  endDate: seriesEndDateSchema.nullable(),
}).superRefine(({ frequency, monthlyPosition, localStart }, ctx) => {
  const valid = frequency === "monthly"
    ? monthlyPosition !== undefined && meetupMonthlyPositions(localStart).includes(monthlyPosition)
    : monthlyPosition === undefined;
  if (!valid) ctx.addIssue({ code: "custom", path: ["monthlyPosition"], message: "Choose a monthly repeat that matches the first date." });
}).refine(({ localStart, endDate }) => !seriesEndDateSchema.safeParse(endDate).success || endDate === null || endDate >= localStart.slice(0, 10), {
  path: ["endDate"], message: "Choose the first Meetup date or a later date.",
});
export const createMeetupSeriesSchema = meetupSeriesProposalSchema.safeExtend({ revision: z.string().regex(/^[0-9a-f]{64}$/) });
export const meetupSeriesProposalPreviewSchema = z.object({
  revision: z.string(),
  dates: z.array(z.object({
    ordinal: z.int().nonnegative(),
    localStart: localStartSchema,
    startAt: z.iso.datetime(),
    clockChange: z.enum(["adjusted", "earlier", "later"]).nullable(),
  })).min(1),
});
export const updateMeetupSchema = meetupFields.extend({ expectedVersion: versionSchema }).superRefine(validateMeetupDetails);
export const meetupSeriesEditSchema = z.strictObject({
  scope: z.enum(["one", "future"]),
  edit: updateMeetupSchema,
  endDate: z.iso.date().nullable().optional(),
}).refine(({ scope, endDate }) => scope === "future" || endDate === undefined, {
  path: ["endDate"], message: "Change the end date for this and following meetups.",
});
export const applyMeetupSeriesEditSchema = meetupSeriesEditSchema.safeExtend({ revision: z.string().regex(/^[0-9a-f]{64}$/) });
export const meetupTransitionSchema = z.object({ expectedVersion: versionSchema }).strict();
export const meetupCancellationSchema = z.union([
  meetupTransitionSchema,
  meetupTransitionSchema.extend({ scope: z.literal("future"), revision: z.string().regex(/^[0-9a-f]{64}$/) }),
]);
export const meetupNoticeDismissalSchema = z.strictObject({ version: versionSchema });

const rsvpFields = z.object({
  answer: meetupAnswerSchema.nullable(),
  participationMode: meetupParticipationModeSchema.nullable(),
  /** Why a member said No. Optional, and only with No. */
  declineReason: meetupDeclineReasonSchema.nullable(),
});

export const meetupRsvpSchema = rsvpFields.extend({
  /** Optional in the request so a tab opened before reasons existed still saves. Read as null. */
  declineReason: meetupDeclineReasonSchema.nullable().default(null),
  proposalRevision: versionSchema,
  expectedRsvpVersion: rsvpVersionSchema,
  /**
   * A current client's explicit choice about its own No: the organizer membership to share the member's community name
   * with, or null to keep it unnamed. Older clients omit it, which never gives consent and clears any.
   */
  shareNameWith: z.uuid().nullable().optional(),
}).strict().refine(
  ({ answer, participationMode }) => answer === "yes" || answer === "maybe" || participationMode === null,
  { path: ["answer"], message: "Only Yes and Maybe can select a participation mode." },
).refine(
  ({ answer, declineReason }) => declineReason === null || answer === "no",
  { path: ["declineReason"], message: "Only No can have a reason." },
).refine(
  ({ answer, shareNameWith }) => shareNameWith === undefined || shareNameWith === null || answer === "no",
  { path: ["shareNameWith"], message: "Only No can share your name this way." },
);

/** The viewer's own choice about naming themselves on a No. Never sent to the organizer about themselves. */
export const meetupNameSharingSchema = z.strictObject({
  organizerId: z.uuid(),
  organizerName: z.string().nullable(),
  /** Whether a new share can be made: Attendee Names is on and neither member has blocked the other. */
  available: z.boolean(),
  /** The viewer chose to show their name on this No. It stays hidden while unavailable. */
  shared: z.boolean(),
  /** This No was saved without the choice, so it must be removed and answered again before sharing. */
  needsNewReply: z.boolean(),
});
export type MeetupNameSharing = z.infer<typeof meetupNameSharingSchema>;
/** The viewer's saved reply. Older clients drop what they do not know inside it. */
const ownRsvpSchema = rsvpFields.extend({ version: rsvpVersionSchema, nameSharing: meetupNameSharingSchema.optional() });

export const saveMeetupFeedbackSchema = z.strictObject({
  /** Null deletes the author's note. */
  body: z.string().trim().min(1, "Write your feedback.")
    .max(meetupFeedbackMaxLength, "Keep feedback to 2,000 characters or fewer.").nullable(),
  expectedVersion: rsvpVersionSchema,
});

export const meetupFeedbackSchema = z.discriminatedUnion("role", [
  z.strictObject({
    role: z.literal("organizer"),
    notes: z.array(z.strictObject({ authorDisplayName: z.string(), body: z.string(), updatedAt: z.iso.datetime() })),
  }),
  z.strictObject({
    role: z.literal("author"),
    note: z.strictObject({ body: z.string(), version: versionSchema, updatedAt: z.iso.datetime() }).nullable(),
    canWrite: z.boolean(),
  }),
]);

export const saveMeetupTimeSuggestionSchema = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("suggest"),
    localStart: localStartSchema,
    utcOffsetMinutes: meetupFields.shape.utcOffsetMinutes,
    /** The zone `localStart` was written in, sent only when the writer's browser does not know the planning zone. */
    timeZone: planningZoneSchema.optional(),
    proposalRevision: versionSchema,
    expectedVersion: rsvpVersionSchema,
    consent: z.literal(true),
  }),
  z.strictObject({
    action: z.literal("withdraw"),
    proposalRevision: versionSchema,
    expectedVersion: versionSchema,
  }),
]);

export const meetupTimeSuggestionSchema = z.discriminatedUnion("role", [
  z.strictObject({
    role: z.literal("organizer"),
    suggestions: z.array(z.strictObject({
      authorDisplayName: z.string(),
      startAt: z.iso.datetime(),
    })),
  }),
  z.strictObject({
    role: z.literal("member"),
    suggestion: z.strictObject({
      startAt: z.iso.datetime(),
    }).nullable(),
    version: rsvpVersionSchema,
    canWrite: z.boolean(),
  }),
]);

const welcomeRevision = { proposalRevision: versionSchema };
const welcomeRequest = { ...welcomeRevision, requestId: z.uuid() };
export const changeMeetupWelcomeSchema = z.discriminatedUnion("action", [
  z.strictObject({ ...welcomeRevision, action: z.literal("volunteer"), shareName: z.literal(true) }),
  z.strictObject({ ...welcomeRevision, action: z.literal("stop") }),
  z.strictObject({ ...welcomeRevision, action: z.literal("request"), offerId: z.uuid(), shareName: z.literal(true) }),
  z.strictObject({ ...welcomeRequest, action: z.literal("accept") }),
  z.strictObject({ ...welcomeRequest, action: z.literal("decline") }),
  z.strictObject({ ...welcomeRequest, action: z.literal("cancel") }),
]);

const welcomePerson = z.strictObject({ id: z.uuid(), displayName: z.string() });
const greetingPerson = welcomePerson.extend({ role: z.enum(["requester", "volunteer"]) });
const meetupWelcomeSchema = z.strictObject({
  canParticipate: z.boolean(),
  volunteering: z.boolean(),
  volunteers: z.array(welcomePerson),
  incoming: z.array(welcomePerson),
  greeting: z.discriminatedUnion("status", [
    greetingPerson.extend({ status: z.literal("pending") }),
    greetingPerson.extend({ status: z.literal("accepted"), membershipId: z.uuid() }),
  ]).nullable(),
  ended: z.boolean(),
});

export const meetupListQuerySchema = z.object({
  view: meetupViewSchema.default("upcoming"),
  cursor: z.uuid().optional(),
}).strict();

export const meetupSummarySchema = z.object({
  id: z.uuid(),
  title: z.string(),
  mode: meetupModeSchema,
  status: z.enum(["proposed", "confirmed", "cancelled"]),
  startAt: z.iso.datetime(),
  durationMinutes: z.int().positive(),
  planningZone: z.string(),
  organizerDisplayName: z.string().nullable(),
  seriesId: z.uuid().optional(),
});

const noticeTimeSchema = z.strictObject({ startAt: z.iso.datetime(), planningZone: planningZoneSchema });
const meetupChangeFieldSchema = z.enum(["start", "planning-zone", "duration", "participation", "location", "meeting-link", "arrival-note"]);
export const meetupNoticeChangeSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("cancelled") }),
  z.strictObject({
    kind: z.literal("updated"), fields: z.array(meetupChangeFieldSchema).min(1), previousTime: noticeTimeSchema.nullable(),
    previousDurationMinutes: durationSchema.optional(),
    /** The recipient's own Yes carried over to the new time. Only the recipient ever receives it. */
    replyCarried: z.literal(true).optional(),
  }),
]);
const ownMeetupChangeNoticeSchema = z.strictObject({
  change: meetupNoticeChangeSchema, currentTime: noticeTimeSchema.nullable(),
  currentDurationMinutes: durationSchema.optional(), needsReply: z.boolean(),
});

export const meetupDetailSchema = meetupSummarySchema.extend({
  id: meetupActionTargetSchema,
  canCancelFollowing: z.literal(true).optional(),
  seriesEdit: z.object({ endDate: z.iso.date().nullable(), stopped: z.boolean(), planningZone: z.string(), canEditFollowing: z.boolean() }).optional(),
  /** Present only when the viewer organized this Meetup. */
  viewerIsOrganizer: z.literal(true).optional(),
  description: z.string(),
  location: z.string(),
  meetingUrl: z.string(),
  arrivalNote: z.string(),
  version: versionSchema,
  proposalRevision: versionSchema,
  /**
   * The saved start as the server reads it in the planning zone, for a browser that does not know the zone. Sent only to a
   * viewer who can edit, and absent from older servers.
   */
  planningStart: z.object({ localStart: localStartSchema, utcOffsetMinutes: z.int() }).optional(),
  counts: z.object({ yes: z.int().nonnegative(), maybe: z.int().nonnegative(), no: z.int().nonnegative() }),
  attendees: z.array(z.object({
    displayName: z.string(), answer: z.enum(["yes", "maybe"]), participationMode: meetupParticipationModeSchema,
    /** Set only on the viewer's own row. */
    isViewer: z.literal(true).optional(),
  })),
  awaitingReplyCount: z.int().nonnegative().nullable(),
  /** Totals of the reasons given with No. Only the organizer and owners receive them, and never who chose what. */
  declineReasons: z.strictObject({
    time: z.int().nonnegative(), place: z.int().nonnegative(), notThisTime: z.int().nonnegative(), none: z.int().nonnegative(),
  }).nullable(),
  ownRsvp: ownRsvpSchema,
  /**
   * Who volunteered their community name with a No. Present only for the organizer while replies are open and
   * Attendee Names is on. Never linked to reasons.
   */
  volunteeredNoNames: z.array(z.string()).optional(),
  /** Present only for this viewer's active, undismissed change notice. */
  ownChangeNotice: ownMeetupChangeNoticeSchema.optional(),
  /** The viewer's own "Show my name on Meetups I'm attending" setting, so the reply form can say whether their name appears. */
  ownAttendanceShown: z.boolean(),
  canEdit: z.boolean(),
  canReschedule: z.boolean(),
  canConfirm: z.boolean(),
  canCancel: z.boolean(),
  canRsvp: z.boolean(),
  canJoin: z.boolean(),
  feedback: meetupFeedbackSchema.nullable(),
  timeSuggestions: meetupTimeSuggestionSchema.nullable().optional(),
  sourceIdea: activityIdeaLinkSchema.optional(),
  welcome: meetupWelcomeSchema.nullable().optional(),
});

export const sharedMeetupSchema = meetupSummarySchema.omit({ organizerDisplayName: true, seriesId: true }).extend({ version: versionSchema });
/** Per-request projection. It belongs to the reader of a Chat card and never to the stored attachment. */
export const sharedMeetupViewerSchema = z.object({
  ownAnswer: meetupAnswerSchema.nullable(),
  replyVersion: z.int().nonnegative(),
  proposalRevision: versionSchema,
  canRsvp: z.boolean(),
  viewerIsOrganizer: z.boolean(),
  going: z.int().nonnegative(),
});
export type SharedMeetupViewer = z.infer<typeof sharedMeetupViewerSchema>;
export const sharedMeetupCardSchema = sharedMeetupSchema.extend({ viewerReply: sharedMeetupViewerSchema.optional() });
export type SharedMeetup = z.infer<typeof sharedMeetupCardSchema>;
export const meetupShareDraftSchema = sharedMeetupSchema.extend({ id: meetupActionTargetSchema });
export type MeetupShareDraft = z.infer<typeof meetupShareDraftSchema>;

export const meetupListSummarySchema = meetupSummarySchema.extend({
  ownAnswer: meetupAnswerSchema.nullable(), viewerIsOrganizer: z.literal(true).optional(),
});
const seriesDateSchema = meetupListSummarySchema.extend({ id: meetupActionTargetSchema });
export const meetupSeriesDatesSchema = z.object({ title: z.string(), dates: z.array(seriesDateSchema) });
export const meetupCancellationPreviewSchema = z.object({
  revision: z.string(), expectedVersion: versionSchema, dates: z.array(seriesDateSchema),
});
export const meetupSeriesEditPreviewSchema = z.object({
  revision: z.string(),
  dates: z.array(z.object({
    ordinal: z.int().nonnegative(),
    title: z.string(),
    before: z.object({ startAt: z.iso.datetime(), durationMinutes: durationSchema }).nullable(),
    after: z.object({ startAt: z.iso.datetime(), durationMinutes: durationSchema }).nullable(),
    saved: z.boolean(),
    adjusted: z.boolean(),
    overridden: z.array(z.enum(["title", "description", "time", "duration", "location", "arrival note"])),
    freshReplies: z.boolean(),
    /** The date has Yes replies and only moves within its day, so some may stand. Says nothing about which, or how many. */
    yesMayCarry: z.boolean(),
    replyCount: z.int().nonnegative(),
  })),
  ruleChanged: z.boolean(),
  /** The monthly rule that following dates take when the change moves them to another day. */
  monthlyRule: z.object({ weekday: z.int().min(0).max(6), position: meetupMonthlyPositionSchema }).optional(),
});
const meetupPrioritySchema = z.strictObject({ id: z.uuid(), title: z.string(), startAt: z.iso.datetime() });
const homeNextMeetupSchema = meetupPrioritySchema.extend({
  durationMinutes: durationSchema.optional(),
  ownAnswer: meetupAnswerSchema.nullable().optional(),
  viewerIsOrganizer: z.literal(true).optional(),
});
export const meetupReplyPrioritySchema = meetupPrioritySchema.extend({
  id: meetupActionTargetSchema,
  durationMinutes: durationSchema.optional(),
  mode: meetupModeSchema.optional(),
  location: z.string().optional(),
  organizerDisplayName: z.string().nullable().optional(),
  proposalRevision: versionSchema.optional(),
  ownRsvp: meetupDetailSchema.shape.ownRsvp.optional(),
  ownAttendanceShown: z.boolean().optional(),
  viewerIsOrganizer: z.literal(true).optional(),
});
export type MeetupReplyPriority = z.infer<typeof meetupReplyPrioritySchema>;
export const meetupChangeNoticeSchema = ownMeetupChangeNoticeSchema.extend({
  meetupId: z.uuid(), title: z.string(), version: versionSchema,
});
export const meetupPrioritiesSchema = z.strictObject({
  quickInvites: z.array(quickInvitePreviewSchema).optional(),
  nextConfirmed: homeNextMeetupSchema.nullable(),
  needsReply: z.array(meetupReplyPrioritySchema).max(3),
  needsReplyTotal: z.int().nonnegative().optional(),
  changeNotices: z.array(meetupChangeNoticeSchema),
  gainingInterest: z.array(activityIdeaPrioritySchema).max(3).optional(),
});
export const meetupPageSchema = z.object({
  items: z.array(meetupListSummarySchema), nextCursor: z.uuid().nullable(),
  nextConfirmed: meetupListSummarySchema.nullable(),
  needsReply: z.array(meetupListSummarySchema.extend(meetupReplyPrioritySchema.pick({
    location: true, proposalRevision: true, ownRsvp: true, ownAttendanceShown: true,
  }).shape)).max(3),
  needsReplyTotal: z.int().nonnegative().optional(),
  changeNotices: z.array(meetupChangeNoticeSchema),
});
export const meetupWriteResultSchema = z.object({ id: z.uuid() });

export type CreateMeetup = z.infer<typeof createMeetupSchema>;
export type MeetupMonthlyPosition = z.infer<typeof meetupMonthlyPositionSchema>;
export type MeetupSeriesProposal = z.infer<typeof meetupSeriesProposalSchema>;
export type MeetupSeriesProposalPreview = z.infer<typeof meetupSeriesProposalPreviewSchema>;
export type UpdateMeetup = z.infer<typeof updateMeetupSchema>;
export type MeetupSeriesEdit = z.infer<typeof meetupSeriesEditSchema>;
export type ApplyMeetupSeriesEdit = z.infer<typeof applyMeetupSeriesEditSchema>;
export type MeetupSeriesEditPreview = z.infer<typeof meetupSeriesEditPreviewSchema>;
export type MeetupTransition = z.infer<typeof meetupTransitionSchema>;
export type MeetupCancellation = z.infer<typeof meetupCancellationSchema>;
export type MeetupSeriesDate = z.infer<typeof seriesDateSchema>;
export type MeetupSeriesDates = z.infer<typeof meetupSeriesDatesSchema>;
export type SaveMeetupFeedback = z.infer<typeof saveMeetupFeedbackSchema>;
export type MeetupFeedback = z.infer<typeof meetupFeedbackSchema>;
export type SaveMeetupTimeSuggestion = z.infer<typeof saveMeetupTimeSuggestionSchema>;
export type MeetupTimeSuggestion = z.infer<typeof meetupTimeSuggestionSchema>;
export type ChangeMeetupWelcome = z.infer<typeof changeMeetupWelcomeSchema>;
export type MeetupWelcome = z.infer<typeof meetupWelcomeSchema>;
export type MeetupDeclineReason = z.infer<typeof meetupDeclineReasonSchema>;
export type MeetupRsvp = z.infer<typeof meetupRsvpSchema>;
export type MeetupListQuery = z.infer<typeof meetupListQuerySchema>;
export type MeetupSummary = z.infer<typeof meetupSummarySchema>;
export type MeetupListSummary = z.infer<typeof meetupListSummarySchema>;
export type MeetupDetail = z.infer<typeof meetupDetailSchema>;
export type MeetupChangeField = z.infer<typeof meetupChangeFieldSchema>;
export type MeetupNoticeChange = z.infer<typeof meetupNoticeChangeSchema>;
export type MeetupUpdateChange = Extract<MeetupNoticeChange, { kind: "updated" }>;
export type MeetupChangeNotice = z.infer<typeof meetupChangeNoticeSchema>;

export function meetupWallTime(startAt: Date | string, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone, calendar: "iso8601", numberingSystem: "latn",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(startAt));
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value;
  return `${value("year")?.padStart(4, "0")}-${value("month")}-${value("day")}T${value("hour")}:${value("minute")}`;
}

function meetupTimeCandidates(localStart: string, planningZone: string) {
  if (!localStartSchema.safeParse(localStart).success || !planningZoneSchema.safeParse(planningZone).success) return [];
  const wall = new Date(localStart + ":00.000Z");
  if (!Number.isFinite(wall.getTime()) || !wall.toISOString().startsWith(localStart)) return [];

  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat("en", { timeZone: planningZone, timeZoneName: "longOffset" });
  } catch (error) {
    if (error instanceof RangeError) return [];
    throw error;
  }

  function offsetAt(epoch: number) {
    const zone = formatter.formatToParts(epoch).find(({ type }) => type === "timeZoneName")?.value;
    if (zone === "GMT") return 0;
    const match = /^GMT([+-])(\d{2}):(\d{2})$/.exec(zone ?? "");
    return match ? (match[1] === "-" ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3])) : undefined;
  }

  const epoch = wall.getTime();
  const day = 24 * 60 * 60_000;
  const offsets = new Set([offsetAt(epoch - day), offsetAt(epoch), offsetAt(epoch + day)]);
  return [...offsets].flatMap((utcOffsetMinutes) => {
    if (utcOffsetMinutes === undefined) return [];
    const utc = epoch - utcOffsetMinutes * 60_000;
    const actualOffset = offsetAt(utc);
    return actualOffset === undefined ? [] : [{ utc, utcOffsetMinutes, shift: actualOffset - utcOffsetMinutes }];
  }).sort((a, b) => a.utc - b.utc);
}

export function meetupTimeOptions(localStart: string, planningZone: string) {
  return meetupTimeCandidates(localStart, planningZone).filter(({ shift }) => shift === 0)
    .map(({ utc, utcOffsetMinutes }) => ({ startAt: new Date(utc).toISOString(), utcOffsetMinutes }));
}

/** Generated dates choose the first repeated time and advance skipped times by the clock gap. */
export function meetupSeriesStart(localStart: string, planningZone: string) {
  const candidates = meetupTimeCandidates(localStart, planningZone);
  const chosen = candidates.find(({ shift }) => shift === 0) ?? candidates.find(({ shift }) => shift > 0);
  return chosen && { startAt: new Date(chosen.utc), adjusted: chosen.shift > 0 };
}
