import { createHash, randomUUID } from "node:crypto";
import { BadRequestException, ConflictException, HttpException, Inject, Injectable, NotFoundException, PayloadTooLargeException } from "@nestjs/common";
import { and, eq } from "drizzle-orm";
import sharp from "sharp";
import { chatPhotoMaxBytes, chatPhotoMaxSide } from "../../../../libs/contracts/src/chat.js";
import type { ChatFeed, ChatPhotoUpload } from "../../../../libs/contracts/src/chat.js";
import { DATABASE } from "../db/database.js";
import type { AppDatabase } from "../db/database.js";
import { chatPhoto } from "../db/schema.js";
import { ChatPhotoFiles, photoNotFound } from "./chat-photo-files.js";
import { livePhoto, requirePhotosOn, requireUploadCapacity } from "./chat-photo-records.js";
import { ChatService } from "./chat.service.js";

const formats = new Set(["jpeg", "png", "webp"]);
// Phone cameras reach about 50 megapixels; anything past this is refused before it is decoded.
const maxInputPixels = 100_000_000;

function invalidPhoto() {
  return new BadRequestException({ code: "INVALID_CHAT_PHOTO" });
}

// Decodes, turns the image upright, drops every piece of metadata, and re-encodes it as WebP no larger than the limit.
async function encode(data: Buffer) {
  try {
    const image = sharp(data, { failOn: "warning", limitInputPixels: maxInputPixels });
    const metadata = await image.metadata();
    if (!metadata.format || !formats.has(metadata.format) || (metadata.pages ?? 1) > 1) throw invalidPhoto();
    const { data: encoded, info } = await image.rotate()
      .resize({ width: chatPhotoMaxSide, height: chatPhotoMaxSide, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82 }).toBuffer({ resolveWithObject: true });
    return { encoded, width: info.width, height: info.height };
  } catch {
    throw invalidPhoto();
  }
}

function isUniqueViolation(error: unknown) {
  return error instanceof Error && "code" in error && error.code === "SQLITE_CONSTRAINT_UNIQUE";
}

@Injectable()
export class ChatPhotosService {
  constructor(
    @Inject(DATABASE) private readonly db: AppDatabase,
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
