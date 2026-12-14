import { Inject, Injectable, Module } from "@nestjs/common";
import type { DynamicModule } from "@nestjs/common";
import { MEETUP_PHOTO_REPORTS, MESSAGE_PHOTOS } from "#messaging/api";
import type { MessagePhotos, PhotoPlace, PhotoPublication } from "#messaging/api";
import type { Database } from "#platform/api";
import { APP_CONFIG, DATABASE } from "#platform/api";
import { ChatPhotoFiles } from "./chat-photo-files.js";
import { claimedPhoto, claimPhoto, livePhoto, releasePhoto } from "./chat-photo-records.js";
import { MeetupPhotoReportsService } from "./meetup-photo-reports.js";
import { ChatPhotosService } from "./chat-photos.service.js";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type ReadDatabase = Pick<Database, "select">;

/** Chat's side of `MESSAGE_PHOTOS`: what Direct Messages and Discussions ask Chat's photo store, for their own routes and inside their own transactions. */
@Injectable()
export class ChatMessagePhotos implements MessagePhotos {
  constructor(
    @Inject(ChatPhotoFiles) private readonly files: ChatPhotoFiles,
    @Inject(ChatPhotosService) private readonly store: ChatPhotosService,
  ) {}

  upload(communityId: string, place: PhotoPlace, operationKey: string, data: unknown, authorize: (db: ReadDatabase) => { id: string }, publication?: PhotoPublication) {
    return this.store.upload(communityId, place, operationKey, data, authorize, publication);
  }

  read(communityId: string, message: (db: ReadDatabase) => string | undefined) {
    return this.store.read(communityId, (db) => {
      const messageId = message(db);
      return messageId === undefined ? undefined : livePhoto(db, communityId, messageId);
    });
  }

  claim(tx: Transaction, place: PhotoPlace, communityId: string, authorId: string, photoId: string, messageId: string) {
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
}

interface PhotoConfig {
  databasePath: string;
  staffEmails?: readonly string[];
}

/** Provides `MESSAGE_PHOTOS`. Direct Messages and Discussions import it; the app passes the same module to both. */
@Module({
  providers: [ChatPhotoFiles, ChatPhotosService, ChatMessagePhotos, MeetupPhotoReportsService,
    { provide: MESSAGE_PHOTOS, useExisting: ChatMessagePhotos }, { provide: MEETUP_PHOTO_REPORTS, useExisting: MeetupPhotoReportsService }],
  exports: [MESSAGE_PHOTOS, MEETUP_PHOTO_REPORTS],
})
export class MessagePhotosModule {
  static register(db: Database, config: PhotoConfig): DynamicModule {
    return {
      module: MessagePhotosModule,
      providers: [{ provide: DATABASE, useValue: db }, { provide: APP_CONFIG, useValue: { staffEmails: [], ...config } }],
    };
  }
}
