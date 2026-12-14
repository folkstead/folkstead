import { Module, NotFoundException } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import { chatPhotosOffCode } from "#contracts/chat";
import type { ChatPhoto, ChatPhotoUpload } from "#contracts/chat";
import type { ChatReportPreview, ChatReportReceipt, CreateChatReport } from "#contracts/chat-reports";
import type { FeatureId } from "#contracts/features";
import { featureEnabled } from "#platform/api";
import type { Database, FeatureRow } from "#platform/api";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type ReadDatabase = Pick<Database, "select">;

/** The token the app binds to Chat's implementation of {@link MessagePhotos}. */
export const MESSAGE_PHOTOS = Symbol("message-photos");
export const MEETUP_PHOTO_REPORTS = Symbol("meetup-photo-reports");

export interface MeetupPhotoReportTarget {
  id: string;
  memberId: string;
  uploaderId: string;
  title: string;
}

/** Called inside the gallery transaction after it verifies the exact photo is visible to this reporter. */
export interface MeetupPhotoReports {
  preview(tx: Transaction, communityId: string, target: MeetupPhotoReportTarget): ChatReportPreview;
  submit(tx: Transaction, communityId: string, target: MeetupPhotoReportTarget, key: string, input: CreateChatReport): ChatReportReceipt;
}

/** Where a photo is added: Community Chat, Announcements, a direct message, or Discussions. */
export type PhotoPlace = "community" | "announcements" | "direct" | "discussion" | "meetup";

/** Publishes one upload in the owning feature's transaction, with a retry key scoped to its destination. */
export interface PhotoPublication {
  scope: string;
  publish(tx: Transaction, uploaderId: string, photoId: string, now: Date): void;
  replay(db: ReadDatabase, photoId: string): void;
}

/** What Chat's photo store does for the other messaging features, so each keeps its own message tables, routes, and access rules. */
export interface MessagePhotos {
  /**
   * Stores one photo for a member to attach to a message in the place. `authorize` is the place's own access rule, its photo
   * switch included: it returns the uploading member, or throws. A 404 from it is answered as a missing photo, except the
   * one {@link photosOff} throws, which passes through. The operation key makes a retry return the same photo.
   */
  upload(communityId: string, place: PhotoPlace, operationKey: string, data: unknown, authorize: (db: ReadDatabase) => { id: string }, publication?: PhotoPublication): Promise<ChatPhotoUpload>;
  /**
   * The image of a message's live photo. `message` is the place's own access rule: it returns the id of a message this reader
   * may load now, or nothing. Every refusal is answered as a missing photo.
   */
  read(communityId: string, message: (db: ReadDatabase) => string | undefined): Promise<Buffer>;
  /** Inside the message's own transaction. Throws CHAT_PHOTO_NOT_FOUND (404) unless the photo is the author's own staged, undiscarded upload for this place. Reads no switch: each place checks its own first. */
  claim(tx: Transaction, place: PhotoPlace, communityId: string, authorId: string, photoId: string, messageId: string): void;
  /** The stored size of a message's live (undiscarded) photo, or null. */
  size(db: ReadDatabase, communityId: string, messageId: string): ChatPhoto | null;
  /** The id of the photo a message claimed, even once discarded, or null. Lets a retried create tell whether it asks for the same photo. */
  claimedPhotoId(db: ReadDatabase, communityId: string, messageId: string): string | null;
  /** Inside the removal transaction: discards the message's photo; its file goes unless a report keeps it. */
  release(tx: Transaction, communityId: string, messageId: string, now: Date): void;
  /** After commit: removes files nothing needs any more. Never throws. */
  sweep(): Promise<void>;
}

const noPhoto = () => new NotFoundException({ code: "CHAT_PHOTO_NOT_FOUND" });

/** What an active member of a place that is on is told when adding or sending a photo while the place's photo switch is off. */
export function photosOff() {
  return new NotFoundException({ code: chatPhotosOffCode });
}

/**
 * Throws {@link photosOff} unless the photo switch is on. Call it only once the membership and the place itself are checked,
 * so that no one else learns the switch is off: a non-member, a suspended or former member, and a place that is off all get
 * the answer for a missing community.
 */
export function requirePhotos(row: FeatureRow, photos: FeatureId) {
  if (!featureEnabled(row, photos)) throw photosOff();
}

/** Whether an exception is the one {@link photosOff} throws. */
export function isPhotosOff(error: unknown) {
  if (!(error instanceof NotFoundException)) return false;
  const response = error.getResponse();
  return typeof response === "object" && "code" in response && response.code === chatPhotosOffCode;
}

const quiet: MessagePhotos = {
  upload: () => Promise.reject(noPhoto()),
  read: () => Promise.reject(noPhoto()),
  claim() { throw noPhoto(); },
  size: () => null,
  claimedPhotoId: () => null,
  release: () => undefined,
  sweep: () => Promise.resolve(),
};

@Module({})
class QuietMessagePhotos {}

/** The do-nothing default: a store with no photos. Nothing can be uploaded or claimed, and no photo is found. For specs, and for apps without Chat. */
export function quietMessagePhotos(): DynamicModule {
  const reports: MeetupPhotoReports = {
    preview() { throw noPhoto(); },
    submit() { throw noPhoto(); },
  };
  return {
    module: QuietMessagePhotos,
    providers: [{ provide: MESSAGE_PHOTOS, useValue: quiet }, { provide: MEETUP_PHOTO_REPORTS, useValue: reports }],
    exports: [MESSAGE_PHOTOS, MEETUP_PHOTO_REPORTS],
  };
}
