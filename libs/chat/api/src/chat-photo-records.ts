import { ForbiddenException, HttpException, HttpStatus } from "@nestjs/common";
import { and, count, eq, gt, isNull } from "drizzle-orm";
import { chatPhotoHourlyLimit } from "#chat/contracts";
import type { PhotoPlace } from "#messaging/api";
import type { Database } from "#platform/api";
import { chatPhoto } from "./schema.js";
import { community } from "#platform/api/schema";
import { photoNotFound } from "./chat-photo-files.js";

type ReadDatabase = Pick<Database, "select">;
type WriteDatabase = Pick<Database, "select" | "update">;

// The owner's switch for the place. Announcements have none: only the owner posts there, and that is the rule. Discussions has none
// here either: it checks its own `discussion-photos` switch before it asks.
export function photosOn(db: ReadDatabase, communityId: string, place: PhotoPlace) {
  if (place === "announcements" || place === "discussion") return true;
  const mode = place === "community" ? community.chatPhotos : community.directMessagePhotos;
  return db.select({ mode }).from(community).where(eq(community.id, communityId)).get()?.mode === "on";
}

// Off stops new photos only; photos already sent stay visible.
export function requirePhotosOn(db: ReadDatabase, communityId: string, place: PhotoPlace) {
  if (!photosOn(db, communityId, place)) throw new ForbiddenException({ code: "CHAT_PHOTOS_DISABLED" });
}

export function requireUploadCapacity(db: ReadDatabase, communityId: string, memberId: string, now: Date) {
  const recent = db.select({ value: count() }).from(chatPhoto).where(and(
    eq(chatPhoto.communityId, communityId), eq(chatPhoto.uploaderId, memberId), gt(chatPhoto.createdAt, new Date(now.getTime() - 3_600_000)),
  )).get()?.value ?? 0;
  if (recent >= chatPhotoHourlyLimit) throw new HttpException({ code: "CHAT_PHOTO_RATE_LIMITED" }, HttpStatus.TOO_MANY_REQUESTS);
}

// A message takes the uploader's own staged photo, once, and only one staged for the message's own place.
export function claimPhoto(tx: WriteDatabase, place: PhotoPlace, communityId: string, memberId: string, photoId: string, messageId: string) {
  const staged = tx.select({ id: chatPhoto.id }).from(chatPhoto).where(and(
    eq(chatPhoto.communityId, communityId), eq(chatPhoto.uploaderId, memberId), eq(chatPhoto.id, photoId), eq(chatPhoto.place, place),
    isNull(chatPhoto.messageId), isNull(chatPhoto.discardedAt),
  )).get();
  if (!staged) throw photoNotFound();
  tx.update(chatPhoto).set({ messageId }).where(eq(chatPhoto.id, photoId)).run();
}

// The message is gone: its photo is discarded, and its file goes unless a report still keeps it.
export function releasePhoto(tx: WriteDatabase, communityId: string, messageId: string, now: Date) {
  tx.update(chatPhoto).set({ discardedAt: now }).where(and(
    eq(chatPhoto.communityId, communityId), eq(chatPhoto.messageId, messageId), isNull(chatPhoto.discardedAt),
  )).run();
}

// The photo of a message that has not been removed.
export function livePhoto(db: ReadDatabase, communityId: string, messageId: string) {
  return db.select().from(chatPhoto).where(and(
    eq(chatPhoto.communityId, communityId), eq(chatPhoto.messageId, messageId), isNull(chatPhoto.discardedAt),
  )).get();
}

// The photo a message claimed, even once it is discarded.
export function claimedPhoto(db: ReadDatabase, communityId: string, messageId: string) {
  return db.select({ id: chatPhoto.id }).from(chatPhoto).where(and(eq(chatPhoto.communityId, communityId), eq(chatPhoto.messageId, messageId))).get();
}

// Keeps the file of a photo for a report's evidence window, even if its message is removed meanwhile.
export function retainPhoto(tx: WriteDatabase, photoId: string, until: Date) {
  const current = tx.select({ retainUntil: chatPhoto.retainUntil }).from(chatPhoto).where(eq(chatPhoto.id, photoId)).get()?.retainUntil;
  if (!current || current < until) tx.update(chatPhoto).set({ retainUntil: until }).where(eq(chatPhoto.id, photoId)).run();
}
