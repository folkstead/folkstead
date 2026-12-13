import { Module, NotFoundException } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import type { ChatPhoto, ChatPhotoUpload } from "#contracts/chat";
import type { Database } from "#platform/api";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type ReadDatabase = Pick<Database, "select">;

/** The token the app binds to Chat's implementation of {@link MessagePhotos}. */
export const MESSAGE_PHOTOS = Symbol("message-photos");

/** Where a photo is added: Community Chat, Announcements, a direct message, or Discussions. */
export type PhotoPlace = "community" | "announcements" | "direct" | "discussion";

/** What Chat's photo store does for the other messaging features, so each keeps its own message tables, routes, and access rules. */
export interface MessagePhotos {
  /**
   * Stores one photo for a member to attach to a message in the place. `authorize` is the place's own access rule, its photo
   * switch included: it returns the uploading member, or throws, and a 404 from it is answered as a missing photo. The
   * operation key makes a retry return the same photo.
   */
  upload(communityId: string, place: PhotoPlace, operationKey: string, data: unknown, authorize: (db: ReadDatabase) => { id: string }): Promise<ChatPhotoUpload>;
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
  return { module: QuietMessagePhotos, providers: [{ provide: MESSAGE_PHOTOS, useValue: quiet }], exports: [MESSAGE_PHOTOS] };
}
