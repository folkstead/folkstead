import { Inject, Injectable, Module } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import { MESSAGE_PHOTOS } from "#messaging/api";
import type { MessagePhotos, PhotoPlace } from "#messaging/api";
import type { Database } from "#platform/api";
import { APP_CONFIG, DATABASE } from "#platform/api";
import { ChatPhotoFiles } from "./chat-photo-files.js";
import { claimedPhoto, claimPhoto, livePhoto, photosOn, releasePhoto, requirePhotosOn } from "./chat-photo-records.js";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type ReadDatabase = Pick<Database, "select">;

/** Chat's side of `MESSAGE_PHOTOS`: what Direct Messages and Discussions ask Chat's photo store, inside their own transactions. */
@Injectable()
export class ChatMessagePhotos implements MessagePhotos {
  constructor(@Inject(ChatPhotoFiles) private readonly files: ChatPhotoFiles) {}

  claim(tx: Transaction, place: PhotoPlace, communityId: string, authorId: string, photoId: string, messageId: string) {
    requirePhotosOn(tx, communityId, place);
    claimPhoto(tx, place, communityId, authorId, photoId, messageId);
  }

  size(db: ReadDatabase, communityId: string, messageId: string) {
    const photo = livePhoto(db, communityId, messageId);
    return photo ? { width: photo.width, height: photo.height } : null;
  }

  claimedPhotoId(db: ReadDatabase, communityId: string, messageId: string) {
    return claimedPhoto(db, communityId, messageId)?.id ?? null;
  }

  release(tx: Transaction, communityId: string, messageId: string, now: Date) {
    releasePhoto(tx, communityId, messageId, now);
  }

  sweep() {
    return this.files.sweep();
  }

  enabled(db: ReadDatabase, communityId: string, place: PhotoPlace) {
    return photosOn(db, communityId, place);
  }
}

interface PhotoConfig {
  databasePath: string;
}

/** Provides `MESSAGE_PHOTOS`. Direct Messages and Discussions import it; the app passes the same module to both. */
@Module({
  providers: [ChatPhotoFiles, ChatMessagePhotos, { provide: MESSAGE_PHOTOS, useExisting: ChatMessagePhotos }],
  exports: [MESSAGE_PHOTOS],
})
export class MessagePhotosModule {
  static register(db: Database, config: PhotoConfig): DynamicModule {
    return {
      module: MessagePhotosModule,
      providers: [{ provide: DATABASE, useValue: db }, { provide: APP_CONFIG, useValue: config }],
    };
  }
}
