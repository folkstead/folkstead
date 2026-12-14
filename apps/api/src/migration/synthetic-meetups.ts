import { crewDemoFixture, identityFixture } from "./synthetic-fixtures.js";
import type { SyntheticCommunity } from "./synthetic-fixtures.js";

export interface SyntheticMeetup {
  id: number;
  organizerId: number;
  title: string;
  description: string | null;
  meetingSpot: string | null;
  meetingAddress: string | null;
  meetupType: "inPerson" | "virtual";
  planningTimeZone: string;
  durationMinutes: number;
  confirmedStart: number | null;
  proposedStart: number | null;
  proposalVersion: number;
  createdAt: number | null;
  providerRoomUrl: string | null;
  seriesId: number | null;
  seriesOrdinal?: number;
  welcomeNote?: string | null;
  seriesAdjusted?: boolean;
}

export interface SyntheticMeetupSeriesTemplate {
  title: string;
  description: string | null;
  welcomeNote: string | null;
  meetingSpot: string | null;
  meetingAddress: string | null;
  anchorWall: number;
  anchorOrdinal: number;
  durationMinutes: number;
  endDate: string | null;
}

export interface SyntheticMeetupSeries extends SyntheticMeetupSeriesTemplate {
  id: number;
  organizerId: number;
  meetupType: SyntheticMeetup["meetupType"];
  planningTimeZone: string;
  frequency?: "daily" | "weekly";
  firstDate: string;
  nextOrdinal: number;
  stopBeforeOrdinal: number | null;
  rules: readonly { beforeOrdinal: number; template: SyntheticMeetupSeriesTemplate }[];
  cancellations: readonly number[];
}

export interface SyntheticMeetupReply {
  meetupId: number;
  memberId: number;
  proposalVersion: number;
  answer: "yes" | "maybe" | "no";
  chatNoticeDueAt: number | null;
}

export interface SyntheticMeetupHistory {
  meetups: readonly SyntheticMeetup[];
  replies: readonly SyntheticMeetupReply[];
  series?: readonly SyntheticMeetupSeries[];
}

function row(id: number, fields: Partial<SyntheticMeetup> = {}): SyntheticMeetup {
  return {
    id, organizerId: 1, title: `Synthetic Meetup ${id}`, description: null,
    meetingSpot: null, meetingAddress: null, meetupType: "inPerson",
    planningTimeZone: "America/Los_Angeles", durationMinutes: 60,
    confirmedStart: null, proposedStart: null, proposalVersion: 0,
    createdAt: null, providerRoomUrl: null, seriesId: null, ...fields,
  };
}

function reply(meetupId: number, memberId: number, proposalVersion: number, answer: SyntheticMeetupReply["answer"]): SyntheticMeetupReply {
  return { meetupId, memberId, proposalVersion, answer, chatNoticeDueAt: null };
}

export function meetupHistoryFixture(variant: "first" | "second" = "first"): SyntheticCommunity & { meetupHistory: SyntheticMeetupHistory } {
  return {
    ...identityFixture(variant),
    slug: `synthetic-meetups-${variant}`,
    name: "Synthetic Meetup history",
    meetupHistory: {
      meetups: [
        row(21, {
          confirmedStart: Date.parse("2025-11-02T08:30:00.123Z"), durationMinutes: 75,
          description: "Synthetic private description", meetingSpot: "Synthetic meeting spot", meetingAddress: "Synthetic street address",
          createdAt: Date.parse("2025-10-30T14:03:02.100Z"),
        }),
        row(24, {
          confirmedStart: Date.parse("2026-01-08T14:00:00.000Z"), proposedStart: Date.parse("2026-01-08T14:00:00.000Z"),
          planningTimeZone: "Asia/Kolkata", durationMinutes: 45, meetupType: "virtual", proposalVersion: 2,
          providerRoomUrl: "https://rooms.example.test/synthetic-provider-room?token=fixture-only",
        }),
        row(27, { organizerId: 7, proposedStart: Date.parse("2026-01-09T20:00:00.000Z"), durationMinutes: 30 }),
        row(30),
        row(31, { proposedStart: Date.parse("2026-01-10T20:00:00.000Z"), planningTimeZone: "Incomplete/Synthetic" }),
        row(33, { proposedStart: Date.parse("2026-01-11T20:00:00.000Z"), seriesId: 1 }),
      ],
      replies: [
        reply(21, 4, 0, "maybe"),
        { ...reply(24, 7, 0, "yes"), chatNoticeDueAt: Date.parse("2026-01-05T12:01:00.000Z") },
        reply(24, 10, 2, "yes"),
        reply(27, 7, 0, "no"),
        reply(30, 10, 0, "yes"),
        reply(31, 10, 0, "no"),
        reply(33, 10, 0, "yes"),
      ],
    },
  };
}

export function meetupCrewDemoFixture(): SyntheticCommunity & { meetupHistory: SyntheticMeetupHistory } {
  return {
    ...crewDemoFixture(),
    meetupHistory: {
      // The pinned seed uses the following week in America/Los_Angeles. Freeze it at fixtureInstant.
      meetups: [
        row(1, { organizerId: 1 }),
        row(2, { organizerId: 15, durationMinutes: 540 }),
        row(3, { organizerId: 9, durationMinutes: 30 }),
        row(4, { organizerId: 3, confirmedStart: Date.parse("2026-01-17T18:00:00.000Z") }),
        row(5, { organizerId: 5, confirmedStart: Date.parse("2026-01-18T21:00:00.000Z"), durationMinutes: 120 }),
      ],
      replies: [],
    },
  };
}

export function meetupSeriesFixture(variant: "first" | "second" = "first"): SyntheticCommunity & {
  meetupHistory: SyntheticMeetupHistory & { series: readonly SyntheticMeetupSeries[] };
} {
  const originalRule = {
    title: "Synthetic Sunday Series", description: "Synthetic series description", welcomeNote: "Use the side entrance.",
    meetingSpot: "Synthetic garden", meetingAddress: null, durationMinutes: 60,
    anchorWall: Date.parse("2026-03-01T02:30:15.125Z"), anchorOrdinal: 0, endDate: null,
  };
  return {
    ...identityFixture(variant),
    slug: `synthetic-meetup-series-${variant}`,
    name: "Synthetic Meetup series",
    meetupHistory: {
      series: [
        {
          ...originalRule,
          id: 8, organizerId: 1, meetupType: "inPerson", planningTimeZone: "America/Los_Angeles",
          firstDate: "2026-03-01", nextOrdinal: 1, stopBeforeOrdinal: 4,
          title: "Synthetic Stopped Rule", anchorWall: Date.parse("2026-03-25T19:00:00Z"), anchorOrdinal: 4,
          // Historical ranges are keyed by exclusive upper bound, independent of input order.
          rules: [
            { beforeOrdinal: 4, template: { ...originalRule, title: "Synthetic Later Rule", durationMinutes: 90,
              anchorWall: Date.parse("2026-03-11T19:00:00Z"), anchorOrdinal: 2, endDate: "2026-03-18" } },
            { beforeOrdinal: 2, template: originalRule },
          ],
          cancellations: [2],
        },
        {
          ...originalRule,
          id: 9, organizerId: 7, meetupType: "virtual", planningTimeZone: "Asia/Kolkata", frequency: "daily",
          title: "Synthetic Daily Series", firstDate: "2026-03-06",
          // Virtue Crew can prune old ranges. Its first remaining template need not anchor ordinal 0.
          anchorWall: Date.parse("2026-03-09T18:45:00Z"), anchorOrdinal: 2, endDate: "2026-03-09",
          nextOrdinal: 1, stopBeforeOrdinal: null, rules: [], cancellations: [1],
        },
      ],
      meetups: [
        row(41, { title: originalRule.title, welcomeNote: originalRule.welcomeNote, meetingSpot: originalRule.meetingSpot,
          seriesId: 8, seriesOrdinal: 0, confirmedStart: Date.parse("2026-03-01T10:30:15.125Z"),
          createdAt: Date.parse("2026-02-26T12:00:00Z"), proposalVersion: 2 }),
        // Synthetic cancellation evidence exercises retaining a saved row and its old link.
        // In a legacy database a deletion normally leaves only the ordinal reservation.
        row(43, { meetingSpot: "Synthetic garden", seriesId: 8, seriesOrdinal: 2,
          proposedStart: Date.parse("2026-03-11T22:00:00Z"), proposalVersion: 4 }),
        row(45, { title: "Synthetic Adjusted Date", seriesId: 8, seriesOrdinal: 4, seriesAdjusted: true,
          confirmedStart: Date.parse("2026-02-24T14:00:00.321Z"), proposalVersion: 3, durationMinutes: 45, meetingSpot: "Synthetic corner" }),
        row(51, { title: "Synthetic Online Date", organizerId: 7, seriesId: 9, seriesOrdinal: 3, meetupType: "virtual",
          planningTimeZone: "Asia/Kolkata", proposedStart: Date.parse("2026-03-06T13:15:00Z"), proposalVersion: 1,
          providerRoomUrl: "https://rooms.example.test/synthetic-series?token=fixture-only" }),
      ],
      replies: [
        reply(41, 4, 1, "maybe"), reply(41, 10, 2, "yes"), reply(43, 10, 4, "no"), reply(45, 4, 3, "yes"),
        { ...reply(51, 7, 1, "yes"), chatNoticeDueAt: Date.parse("2026-03-07T12:00:00Z") },
      ],
    },
  };
}
