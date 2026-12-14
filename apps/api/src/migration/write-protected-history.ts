import { randomUUID } from "node:crypto";
import { and, count, eq } from "drizzle-orm";
import { meetupAttendanceSharing } from "#meetups/api/schema";
import type { Database } from "#platform/api";
import { chatMessage, chatMessageMeetup, chatPhoto, directMessage, virtueCrewIdentity, virtueCrewMessage } from "../db/schema.js";
import { resolveImportedMeetupId } from "./import-meetups.js";
import type { PreparedProtectedHistory } from "./prepare-protected-history.js";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
export interface ProtectedWrite {
  communityId: string;
  prepared: PreparedProtectedHistory;
  storageKeys: ReadonlyMap<number, string>;
}

export const emptyProtectedDestination = { messagePhotos: 0, meetupLinks: 0, attendanceNotices: 0, redactedAttendanceNotices: 0 };
export type ProtectedDestination = typeof emptyProtectedDestination;

export function writeProtectedHistory(tx: Transaction, slug: string, preparedWrite: ProtectedWrite) {
  const { communityId, prepared, storageKeys } = preparedWrite;
  const messages = tx.select().from(virtueCrewMessage).where(eq(virtueCrewMessage.communityId, communityId)).all();
  const mappings = new Map(messages.map((mapping) => [mapping.sourceId, mapping]));
  const mappingFor = (sourceId: number) => {
    const mapping = mappings.get(sourceId);
    if (!mapping) throw new Error("Missing protected history message");
    return mapping;
  };

  for (const [sourceId, photo] of prepared.photos) {
    const mapping = mappingFor(sourceId);
    const storageKey = storageKeys.get(sourceId);
    const message = mapping.feed
      ? tx.select({ authorId: chatMessage.authorId, createdAt: chatMessage.createdAt }).from(chatMessage).where(and(
        eq(chatMessage.communityId, communityId), eq(chatMessage.feed, mapping.feed), eq(chatMessage.id, mapping.messageId),
      )).get()
      : tx.select({ authorId: directMessage.authorId, createdAt: directMessage.createdAt }).from(directMessage).where(and(
        eq(directMessage.communityId, communityId), eq(directMessage.id, mapping.messageId),
      )).get();
    if (!message || !storageKey) throw new Error("Missing staged photo or its message");
    const id = randomUUID();
    tx.insert(chatPhoto).values({
      id, storageKey, communityId, messageId: mapping.messageId, place: mapping.feed ?? "direct",
      uploaderId: message.authorId, createdAt: message.createdAt, operationKey: id, fingerprint: "synthetic-import",
      width: photo.width, height: photo.height,
    }).run();
  }

  let inlineLinks = 0;
  for (const { message, sourceMeetupId, resolved } of prepared.links) {
    const mapping = mappingFor(message.id);
    const meetupId = resolveImportedMeetupId(tx, communityId, sourceMeetupId);
    if (resolved !== (meetupId !== undefined)) throw new Error("Meetup link reconciliation failed");
    if (meetupId && mapping.feed === "community") {
      tx.insert(chatMessageMeetup).values({ communityId, feed: mapping.feed, messageId: mapping.messageId, meetupId }).run();
      continue;
    }
    if (!meetupId && message.body.trim()) continue;
    // Only Community Chat has Meetup cards. Keep the other shares in their original feed or pair as links.
    const link = meetupId ? `[View Meetup](/c/${slug}/meetups/${meetupId})` : "Meetup unavailable";
    // An unfinished Markdown code fence in the caption cannot swallow a link placed before it.
    const body = message.body.trim() ? `${link}\n\n${message.body}` : link;
    const updated = mapping.feed
      ? tx.update(chatMessage).set({ body }).where(and(
        eq(chatMessage.communityId, communityId), eq(chatMessage.feed, mapping.feed), eq(chatMessage.id, mapping.messageId),
      )).returning({ body: chatMessage.body }).get()
      : tx.update(directMessage).set({ body }).where(and(
        eq(directMessage.communityId, communityId), eq(directMessage.id, mapping.messageId),
      )).returning({ body: directMessage.body }).get();
    if (meetupId && updated?.body === body) inlineLinks++;
  }

  const members = tx.select({ sourceId: virtueCrewIdentity.sourceId, memberId: virtueCrewIdentity.membershipId })
    .from(virtueCrewIdentity).where(and(eq(virtueCrewIdentity.communityId, communityId), eq(virtueCrewIdentity.sourceKind, "member"))).all();
  for (const { sourceId, memberId } of members) {
    if (prepared.hiddenMembers.has(sourceId)) tx.insert(meetupAttendanceSharing).values({ communityId, memberId, shown: false }).run();
  }
  for (const { message, sourceMeetupId, shared } of prepared.notices) {
    const mapping = mappingFor(message.id);
    const meetupId = resolveImportedMeetupId(tx, communityId, sourceMeetupId);
    if (!meetupId || mapping.feed !== "community") throw new Error("Missing scoped attendance notice");
    tx.update(chatMessage).set({ body: null, noticeKind: "meetup-attendance", noticeMeetupId: meetupId, noticeShared: shared })
      .where(and(eq(chatMessage.communityId, communityId), eq(chatMessage.feed, mapping.feed), eq(chatMessage.id, mapping.messageId))).run();
  }

  const notices = tx.select({ shared: chatMessage.noticeShared }).from(chatMessage)
    .where(and(eq(chatMessage.communityId, communityId), eq(chatMessage.noticeKind, "meetup-attendance"))).all();
  const counts: ProtectedDestination = {
    messagePhotos: tx.select({ value: count() }).from(chatPhoto).where(eq(chatPhoto.communityId, communityId)).get()?.value ?? 0,
    meetupLinks: inlineLinks
      + (tx.select({ value: count() }).from(chatMessageMeetup).where(eq(chatMessageMeetup.communityId, communityId)).get()?.value ?? 0),
    attendanceNotices: notices.length,
    redactedAttendanceNotices: notices.filter(({ shared }) => shared === false).length,
  };
  return {
    counts,
    matches: counts.messagePhotos === prepared.photos.size
      && counts.meetupLinks === prepared.links.filter(({ resolved }) => resolved).length
      && counts.attendanceNotices === prepared.notices.length
      && counts.redactedAttendanceNotices === prepared.notices.filter(({ shared }) => !shared).length,
  };
}
