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
