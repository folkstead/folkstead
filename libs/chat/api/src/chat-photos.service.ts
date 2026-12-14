import { createHash, randomUUID } from "node:crypto";
import { BadRequestException, ConflictException, HttpException, Inject, Injectable, NotFoundException, PayloadTooLargeException } from "@nestjs/common";
import { and, eq } from "drizzle-orm";
import { chatPhotoMaxBytes, chatPhotoMaxSide } from "#chat/contracts";
import type { ChatPhotoUpload } from "#contracts/chat";
import { isPhotosOff } from "#messaging/api";
import type { PhotoPlace, PhotoPublication } from "#messaging/api";
import type { Database } from "#platform/api";
import { chatPhoto } from "./schema.js";
import { ChatPhotoFiles, photoNotFound } from "./chat-photo-files.js";
import { requireUploadCapacity } from "./chat-photo-records.js";
import { DATABASE, encodePhoto } from "#platform/api";

type ReadDatabase = Pick<Database, "select">;
type PhotoRow = typeof chatPhoto.$inferSelect;

function invalidPhoto() {
  return new BadRequestException({ code: "INVALID_CHAT_PHOTO" });
}

// Decodes, turns the image upright, drops every piece of metadata, and re-encodes it as WebP no larger than the limit.
function encode(data: Buffer) {
  return encodePhoto(data, { kind: "fit", maxSide: chatPhotoMaxSide }, invalidPhoto);
}

// A refusal while checking who may add a photo looks like a missing photo, as it does when reading one. The one exception is
// the place telling an active member its photo switch is off, which it does only after every other check has passed.
function hidden<T>(check: () => T): T {
  try {
    return check();
  } catch (error) {
    if (error instanceof NotFoundException && !isPhotosOff(error)) throw photoNotFound();
    throw error;
  }
}

function isUniqueViolation(error: unknown) {
  return error instanceof Error && "code" in error && error.code === "SQLITE_CONSTRAINT_UNIQUE";
}

@Injectable()
export class ChatPhotosService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(ChatPhotoFiles) private readonly files: ChatPhotoFiles,
  ) {}

  // Stores one photo for the member to attach to a message in the place. `authorize` is the place's own access rule, its
  // photo switch included: it returns the uploading member, or throws. A 404 from it reads as a missing photo, except the one
  // that says photos are off. The operation key makes a retry return the same photo.
  async upload(
    communityId: string, place: PhotoPlace, operationKey: string, data: unknown, access: (db: ReadDatabase) => { id: string },
    publication?: PhotoPublication,
  ): Promise<ChatPhotoUpload> {
    const authorize = (db: ReadDatabase) => hidden(() => access(db));
    const member = authorize(this.db);
    if (!Buffer.isBuffer(data) || data.length === 0) throw invalidPhoto();
    if (data.length > chatPhotoMaxBytes) throw new PayloadTooLargeException({ code: "CHAT_PHOTO_TOO_LARGE" });
    const digest = createHash("sha256");
    if (publication) digest.update(publication.scope).update("\0");
    const fingerprint = digest.update(data).digest("hex");
    const replay = (db: ReadDatabase) => {
      const original = db.select().from(chatPhoto).where(and(
        eq(chatPhoto.communityId, communityId), eq(chatPhoto.uploaderId, member.id), eq(chatPhoto.operationKey, operationKey),
      )).get();
      if (original && (original.fingerprint !== fingerprint || original.place !== place)) throw new ConflictException({ code: "CREATE_OPERATION_CONFLICT" });
      if (original) {
        authorize(db);
        publication?.replay(db, original.id);
      }
      return original;
    };
    const original = replay(this.db);
    if (original) return { id: original.id, width: original.width, height: original.height };
    requireUploadCapacity(this.db, communityId, member.id, new Date());
    const { encoded, width, height } = await encode(data);
    // Uploads nobody sent are cleared as new ones arrive, so a long-running server leaves no orphans.
    await this.files.sweep();
    const storageKey = await this.files.store(communityId, encoded);
    let committed = false;
    try {
      const result = this.db.transaction((tx) => {
        const current = authorize(tx);
        const now = new Date();
        const previous = publication ? replay(tx) : undefined;
        if (previous) return { row: previous, inserted: false };
        requireUploadCapacity(tx, communityId, current.id, now);
        const row = tx.insert(chatPhoto).values({
          id: randomUUID(), communityId, uploaderId: current.id, operationKey, fingerprint, storageKey, width, height, place, createdAt: now,
        }).returning().get();
        publication?.publish(tx, current.id, row.id, now);
        return { row, inserted: true };
      }, { behavior: "immediate" });
      committed = result.inserted;
      return { id: result.row.id, width: result.row.width, height: result.row.height };
    } catch (error) {
      // A concurrent retry stored the same photo first.
      if (isUniqueViolation(error)) {
        const raced = replay(this.db);
        if (raced) return { id: raced.id, width: raced.width, height: raced.height };
      }
      throw error;
    } finally {
      if (!committed) await this.files.discard(communityId, storageKey);
    }
  }

  // The image of a message, only for a member who can read that message. `find` is the place's own access rule: it
  // returns the live photo of a message this reader may load, or nothing. Every refusal looks like a missing photo.
  async read(communityId: string, find: (db: ReadDatabase) => PhotoRow | undefined) {
    try {
      const photo = find(this.db);
      if (!photo) throw photoNotFound();
      const image = await this.files.read(communityId, photo.storageKey);
      if (!find(this.db)) throw photoNotFound();
      return image;
    } catch (error) {
      if (error instanceof HttpException && !(error instanceof NotFoundException)) throw error;
      if (error instanceof NotFoundException) throw photoNotFound();
      throw error;
    }
  }
}
