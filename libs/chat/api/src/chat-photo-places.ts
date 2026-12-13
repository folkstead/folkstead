import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import type { ChatFeed } from "#contracts/chat";
import { ConversationsService } from "#discussions/api";
import { DirectMessagesService } from "#direct-messages/api";
import { photoNotFound } from "./chat-photo-files.js";
import { livePhoto } from "./chat-photo-records.js";
import { ChatPhotosService } from "./chat-photos.service.js";
import { ChatService } from "./chat.service.js";

// A refusal while checking who may add a photo looks like a missing photo, as it does when reading one.
function hidden<T>(check: () => T): T {
  try {
    return check();
  } catch (error) {
    if (error instanceof NotFoundException) throw photoNotFound();
    throw error;
  }
}

/**
 * Where each place's photos are added and read: the access rule of the place (who may post, who may read the message),
 * handed to the one upload and read path in `ChatPhotosService`. Direct Messages and Discussions keep their own
 * tables and rules; Chat asks them, never the other way round.
 */
@Injectable()
export class ChatPhotoPlaces {
  constructor(
    @Inject(ChatPhotosService) private readonly photos: ChatPhotosService,
    @Inject(ChatService) private readonly chat: ChatService,
    @Inject(DirectMessagesService) private readonly directMessages: DirectMessagesService,
    @Inject(ConversationsService) private readonly conversations: ConversationsService,
  ) {}

  // Community Chat takes any active member while its photos are on; Announcements take only whoever may post there.
  uploadToFeed(accountId: string, communityId: string, feed: ChatFeed, operationKey: string, data: unknown) {
    return this.photos.upload(communityId, feed, operationKey, data, (db) => hidden(() => {
      const member = this.chat.feedAccess(accountId, communityId, feed, db);
      this.chat.requirePosting(member, feed);
      this.chat.requirePhotos(member, feed);
      return member;
    }));
  }

  // A message's photo is served only as the message reads, so a photo its switch hides is not found.
  readFromFeed(accountId: string, communityId: string, feed: ChatFeed, messageId: string) {
    return this.photos.read(communityId, (db) => {
      const message = this.chat.visibleMessage(db, this.chat.feedAccess(accountId, communityId, feed, db), feed, messageId);
      return message && !message.removed && message.photo ? livePhoto(db, communityId, messageId) : undefined;
    });
  }

  // A participant who can send a photo in the conversation now.
  uploadToConversation(accountId: string, communityId: string, conversationId: string, operationKey: string, data: unknown) {
    return this.photos.upload(communityId, "direct", operationKey, data, (db) => hidden(
      () => this.directMessages.photoSender(db, accountId, communityId, conversationId).member,
    ));
  }

  readFromConversation(accountId: string, communityId: string, conversationId: string, messageId: string) {
    return this.photos.read(communityId, (db) => {
      const participant = this.directMessages.participant(db, accountId, communityId, conversationId);
      if (!this.directMessages.photosShown(participant)) return undefined;
      const message = this.directMessages.message(db, participant, messageId);
      return message && !message.removedAt ? livePhoto(db, communityId, messageId) : undefined;
    });
  }

  // Any active member may add a photo to a topic or a reply they are posting.
  uploadToDiscussions(accountId: string, communityId: string, operationKey: string, data: unknown) {
    return this.photos.upload(communityId, "discussion", operationKey, data, () => hidden(() => this.conversations.member(accountId, communityId)));
  }

  // The photo of a topic, or of one of its replies.
  readFromDiscussion(accountId: string, communityId: string, threadId: string, replyId?: string) {
    return this.photos.read(communityId, (db) => livePhoto(db, communityId, this.conversations.photoTarget(db, accountId, communityId, threadId, replyId)));
  }
}
