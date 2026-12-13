import { Inject, Injectable } from "@nestjs/common";
import type { ChatFeed } from "#contracts/chat";
import { livePhoto } from "./chat-photo-records.js";
import { ChatPhotosService } from "./chat-photos.service.js";
import { ChatService } from "./chat.service.js";

/**
 * Where a shared feed's photos are added and read: the feed's access rule (who may post, who may read the message), handed
 * to the one upload and read path in `ChatPhotosService`. Direct Messages and Discussions serve their own photos through
 * `MESSAGE_PHOTOS`, with their own rules.
 */
@Injectable()
export class ChatPhotoPlaces {
  constructor(
    @Inject(ChatPhotosService) private readonly photos: ChatPhotosService,
    @Inject(ChatService) private readonly chat: ChatService,
  ) {}

  // Community Chat takes any active member while its photos are on; Announcements take only whoever may post there.
  uploadToFeed(accountId: string, communityId: string, feed: ChatFeed, operationKey: string, data: unknown) {
    return this.photos.upload(communityId, feed, operationKey, data, (db) => {
      const member = this.chat.feedAccess(accountId, communityId, feed, db);
      this.chat.requirePosting(member, feed);
      this.chat.requirePhotos(member, feed);
      return member;
    });
  }

  // A message's photo is served only as the message reads, so a photo its switch hides is not found.
  readFromFeed(accountId: string, communityId: string, feed: ChatFeed, messageId: string) {
    return this.photos.read(communityId, (db) => {
      const message = this.chat.visibleMessage(db, this.chat.feedAccess(accountId, communityId, feed, db), feed, messageId);
      return message && !message.removed && message.photo ? livePhoto(db, communityId, messageId) : undefined;
    });
  }
}
