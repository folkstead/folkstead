import type { ChatPhoto } from "#contracts/chat";
import type { Database } from "#platform/api";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type ReadDatabase = Pick<Database, "select">;

/** The token the app binds to Chat's implementation of {@link MessagePhotos}. */
export const MESSAGE_PHOTOS = Symbol("message-photos");

/** Where a photo is added: Community Chat, Announcements, a direct message, or Discussions. */
export type PhotoPlace = "community" | "announcements" | "direct" | "discussion";

/** What Chat tells the other messaging features about photos, so each keeps its own message tables. */
export interface MessagePhotos {
  /** Inside the message's own transaction. Throws CHAT_PHOTOS_DISABLED (403) when the owner's switch for the place is off (Discussions checks its own switch first), and CHAT_PHOTO_NOT_FOUND (404) unless the photo is the author's own staged, undiscarded upload for this place. */
  claim(tx: Transaction, place: PhotoPlace, communityId: string, authorId: string, photoId: string, messageId: string): void;
  /** The stored size of a message's live (undiscarded) photo, or null. */
  size(db: ReadDatabase, communityId: string, messageId: string): ChatPhoto | null;
  /** The id of the photo a message claimed, even once discarded, or null. Lets a retried create tell whether it asks for the same photo. */
  claimedPhotoId(db: ReadDatabase, communityId: string, messageId: string): string | null;
  /** Inside the removal transaction: discards the message's photo; its file goes unless a report keeps it. */
  release(tx: Transaction, communityId: string, messageId: string, now: Date): void;
  /** After commit: removes files nothing needs any more. Never throws. */
  sweep(): Promise<void>;
  /** Whether the owner allows new photos in this place. Always true for announcements, whose rule is who may post, and for Discussions, which checks its own `discussion-photos` switch before it asks. */
  enabled(db: ReadDatabase, communityId: string, place: PhotoPlace): boolean;
}
