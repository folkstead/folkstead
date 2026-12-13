import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, eq, isNotNull, isNull, lt, lte, or } from "drizzle-orm";
import type { Database } from "#platform/api";
import { APP_CONFIG, CommunityPhotoFiles, DATABASE } from "#platform/api";
import { chatPhoto } from "./schema.js";

// A photo that no message claims within this long is discarded, and its file removed.
export const stagedPhotoLifetimeMs = 24 * 3_600_000;

export function photoNotFound() {
  return new NotFoundException({ code: "CHAT_PHOTO_NOT_FOUND" });
}

// The files of Community Chat photos, beside the database in one directory for each community, named by a random key.
// A file is removed once its photo is discarded and no report still needs it; the database rows say which.
interface PhotoConfig {
  databasePath: string;
}

@Injectable()
export class ChatPhotoFiles {
  private readonly files: CommunityPhotoFiles;

  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(APP_CONFIG) config: PhotoConfig,
  ) {
    this.files = new CommunityPhotoFiles(config.databasePath, "chat-photos", photoNotFound);
  }

  store(communityId: string, data: Buffer) {
    return this.files.store(communityId, data);
  }

  read(communityId: string, storageKey: string) {
    return this.files.read(communityId, storageKey);
  }

  discard(communityId: string, storageKey: string) {
    return this.files.discard(communityId, storageKey);
  }

  // Discards photos that were never sent, then removes the file of every discarded photo that no report keeps.
  async sweep(now = new Date()) {
    try {
      this.db.update(chatPhoto).set({ discardedAt: now }).where(and(
        isNull(chatPhoto.messageId), isNull(chatPhoto.discardedAt), lt(chatPhoto.createdAt, new Date(now.getTime() - stagedPhotoLifetimeMs)),
      )).run();
      const due = this.db.select({ id: chatPhoto.id, communityId: chatPhoto.communityId, storageKey: chatPhoto.storageKey }).from(chatPhoto).where(and(
        isNull(chatPhoto.fileRemovedAt), isNotNull(chatPhoto.discardedAt), or(isNull(chatPhoto.retainUntil), lte(chatPhoto.retainUntil, now)),
      )).all();
      for (const photo of due) {
        await this.discard(photo.communityId, photo.storageKey);
        this.db.update(chatPhoto).set({ fileRemovedAt: now }).where(eq(chatPhoto.id, photo.id)).run();
      }
    } catch {
      console.error("Folkstead could not remove a discarded chat photo file.");
    }
  }
}
