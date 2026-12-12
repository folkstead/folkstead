import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, eq, isNotNull, isNull, lt, lte, or } from "drizzle-orm";
import { z } from "zod";
import { APP_CONFIG } from "../config.js";
import type { AppConfig } from "../config.js";
import { DATABASE } from "../db/database.js";
import type { AppDatabase } from "../db/database.js";
import { chatPhoto } from "../db/schema.js";

// A photo that no message claims within this long is discarded, and its file removed.
export const stagedPhotoLifetimeMs = 24 * 3_600_000;

export function photoNotFound() {
  return new NotFoundException({ code: "CHAT_PHOTO_NOT_FOUND" });
}

// The files of Community Chat photos, beside the database in one directory for each community, named by a random key.
// A file is removed once its photo is discarded and no report still needs it; the database rows say which.
@Injectable()
export class ChatPhotoFiles {
  private readonly directory: string;

  constructor(
    @Inject(DATABASE) private readonly db: AppDatabase,
    @Inject(APP_CONFIG) config: AppConfig,
  ) {
    this.directory = resolve(dirname(config.databasePath), "chat-photos");
  }

  private path(communityId: string, storageKey: string) {
    if (!z.uuid().safeParse(communityId).success || !z.uuid().safeParse(storageKey).success) throw photoNotFound();
    return resolve(this.directory, communityId, storageKey + ".webp");
  }

  async store(communityId: string, data: Buffer) {
    const storageKey = randomUUID();
    const file = this.path(communityId, storageKey);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, data, { flag: "wx" });
    return storageKey;
  }

  async read(communityId: string, storageKey: string) {
    try {
      return await readFile(this.path(communityId, storageKey));
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") throw photoNotFound();
      throw error;
    }
  }

  async discard(communityId: string, storageKey: string) {
    await rm(this.path(communityId, storageKey), { force: true });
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
