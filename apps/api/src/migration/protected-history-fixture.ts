import sharp from "sharp";
import { chatHistoryFixture } from "./chat-history-fixture.js";
import { fixtureInstant } from "./synthetic-fixtures.js";
import { meetupHistoryFixture } from "./synthetic-meetups.js";

export interface SyntheticProtectedHistory {
  photos: readonly { messageId: number; bytes: Buffer }[];
  meetupLinks: readonly { messageId: number; meetupId: number }[];
  attendanceNotices: readonly { id: number; memberId: number; meetupId: number; createdAt: Date }[];
  hiddenAttendanceMemberIds: readonly number[];
}

export async function protectedHistoryFixture(variant: "first" | "second" = "first") {
  const { chatHistory, ...identity } = chatHistoryFixture(variant);
  const { meetupHistory } = meetupHistoryFixture(variant);
  const jpeg = (width: number, height: number) => sharp({
    create: { width, height, channels: 3, background: "#456d88" },
  }).jpeg().toBuffer();
  const [community, announcement, direct] = await Promise.all([jpeg(1700, 37), jpeg(40, 23), jpeg(17, 25)]);
  const protection: SyntheticProtectedHistory = {
    photos: [
      { messageId: 2, bytes: community }, { messageId: 8, bytes: announcement }, { messageId: 11, bytes: direct },
      { messageId: 53, bytes: direct },
    ],
    meetupLinks: [
      { messageId: 15, meetupId: 21 }, { messageId: 16, meetupId: 24 }, { messageId: 17, meetupId: 27 },
      { messageId: 18, meetupId: 30 }, { messageId: 70, meetupId: 21 },
    ],
    attendanceNotices: [
      { id: 19, memberId: 10, meetupId: 24, createdAt: fixtureInstant },
      { id: 20, memberId: 7, meetupId: 21, createdAt: fixtureInstant },
      { id: 21, memberId: 7, meetupId: 24, createdAt: fixtureInstant },
      { id: 22, memberId: 10, meetupId: 30, createdAt: fixtureInstant },
    ],
    hiddenAttendanceMemberIds: [10],
  };
  const source = {
    ...identity,
    slug: `synthetic-protected-history-${variant}`,
    meetupHistory: { ...meetupHistory, replies: [
      ...meetupHistory.replies, { memberId: 7, meetupId: 21, answer: "yes" as const, proposalVersion: 0, chatNoticeDueAt: null },
    ] },
    chatHistory: { ...chatHistory, messages: [
      ...chatHistory.messages.map((message) => message.id === 2 ? { ...message, body: "" } : message),
      { id: 15, scope: "community" as const, authorId: 1, body: "", createdAt: fixtureInstant },
      { id: 16, scope: "announcements" as const, authorId: 1, body: "Synthetic announcement caption", createdAt: fixtureInstant },
      { id: 17, scope: [7, 10] as const, authorId: 7, body: "", createdAt: fixtureInstant },
      { id: 18, scope: "community" as const, authorId: 1, body: "", createdAt: fixtureInstant },
    ] },
  };
  return { source, protection };
}
