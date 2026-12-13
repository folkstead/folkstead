import { createHash, randomUUID } from "node:crypto";
import { BadRequestException, ConflictException, HttpException, Inject, Injectable, NotFoundException, PayloadTooLargeException } from "@nestjs/common";
import { and, eq } from "drizzle-orm";
import { chatPhotoMaxBytes, chatPhotoMaxSide } from "#chat/contracts";
import type { ChatFeed, ChatPhotoUpload } from "#contracts/chat";
import type { Database } from "#platform/api";
import { chatPhoto } from "./schema.js";
import { ChatPhotoFiles, photoNotFound } from "./chat-photo-files.js";
import { livePhoto, requirePhotosOn, requireUploadCapacity } from "./chat-photo-records.js";
import { DATABASE, encodePhoto } from "#platform/api";
import { ChatService } from "./chat.service.js";

function invalidPhoto() {
  return new BadRequestException({ code: "INVALID_CHAT_PHOTO" });
}

// Decodes, turns the image upright, drops every piece of metadata, and re-encodes it as WebP no larger than the limit.
function encode(data: Buffer) {
  return encodePhoto(data, { kind: "fit", maxSide: chatPhotoMaxSide }, invalidPhoto);
}

function isUniqueViolation(error: unknown) {
  return error instanceof Error && "code" in error && error.code === "SQLITE_CONSTRAINT_UNIQUE";
}

@Injectable()
export class ChatPhotosService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(ChatService) private readonly chat: ChatService,
    @Inject(ChatPhotoFiles) private readonly files: ChatPhotoFiles,
  ) {}

  // Stores one photo for the member to attach to a message. The operation key makes a retry return the same photo.
  async upload(accountId: string, communityId: string, feed: ChatFeed, operationKey: string, data: unknown): Promise<ChatPhotoUpload> {
    if (feed !== "community") throw photoNotFound();
    const member = this.chat.access(accountId, communityId);
    requirePhotosOn(this.db, communityId);
    if (!Buffer.isBuffer(data) || data.length === 0) throw invalidPhoto();
    if (data.length > chatPhotoMaxBytes) throw new PayloadTooLargeException({ code: "CHAT_PHOTO_TOO_LARGE" });
    const fingerprint = createHash("sha256").update(data).digest("hex");
    const replay = () => {
      const original = this.db.select().from(chatPhoto).where(and(
        eq(chatPhoto.communityId, communityId), eq(chatPhoto.uploaderId, member.id), eq(chatPhoto.operationKey, operationKey),
      )).get();
      if (original && original.fingerprint !== fingerprint) throw new ConflictException({ code: "CREATE_OPERATION_CONFLICT" });
      return original;
    };
    const original = replay();
    if (original) return { id: original.id, width: original.width, height: original.height };
    requireUploadCapacity(this.db, communityId, member.id, new Date());
    const { encoded, width, height } = await encode(data);
    // Uploads nobody sent are cleared as new ones arrive, so a long-running server leaves no orphans.
    await this.files.sweep();
    const storageKey = await this.files.store(communityId, encoded);
    try {
      return this.db.transaction((tx) => {
        const current = this.chat.access(accountId, communityId, tx);
        requirePhotosOn(tx, communityId);
        const now = new Date();
        requireUploadCapacity(tx, communityId, current.id, now);
        const row = tx.insert(chatPhoto).values({
          id: randomUUID(), communityId, uploaderId: current.id, operationKey, fingerprint, storageKey, width, height, createdAt: now,
        }).returning().get();
        return { id: row.id, width: row.width, height: row.height };
      }, { behavior: "immediate" });
    } catch (error) {
      await this.files.discard(communityId, storageKey);
      // A concurrent retry stored the same photo first.
      if (isUniqueViolation(error)) {
        const raced = replay();
        if (raced) return { id: raced.id, width: raced.width, height: raced.height };
      }
      throw error;
    }
  }

  // The image of a message, only for a member who can read that message. Every refusal looks like a missing photo.
  async read(accountId: string, communityId: string, feed: ChatFeed, messageId: string) {
    try {
      if (feed !== "community") throw photoNotFound();
      const member = this.chat.access(accountId, communityId);
      const message = this.chat.visibleMessage(this.db, member, feed, messageId);
      const photo = message && !message.removed && message.photo ? livePhoto(this.db, communityId, messageId) : undefined;
      if (!photo) throw photoNotFound();
      const image = await this.files.read(communityId, photo.storageKey);
      this.chat.access(accountId, communityId);
      return image;
    } catch (error) {
      if (error instanceof HttpException && !(error instanceof NotFoundException)) throw error;
      if (error instanceof NotFoundException) throw photoNotFound();
      throw error;
    }
  }
}
