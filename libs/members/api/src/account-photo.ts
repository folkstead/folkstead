import { createHash, randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import {
  BadRequestException, Body, ConflictException, Controller, Delete, Get, Header, Inject, Injectable, NotFoundException,
  Patch, PayloadTooLargeException, Put, Query, Req, StreamableFile, UseGuards,
} from "@nestjs/common";
import { eq } from "drizzle-orm";
import type { Request } from "express";
import { z } from "zod";
import { createOperationHeader, createOperationSchema } from "#contracts/create-operation";
import { profilePhotoMaxBytes, profilePhotoSide } from "#contracts/profile-photo";
import { accountPhotoPreferenceSchema, accountPhotoRemovalSchema, accountPhotoUploadSchema } from "#members/contracts";
import type { AccountPhoto } from "#members/contracts";
import { APP_CONFIG, DATABASE, encodePhoto, photoVersion, platformAccount, SessionGuard, validation } from "#platform/api";
import type { Database, MemberLifecycleSource } from "#platform/api";
import { accountPhoto } from "./schema.js";

// A file this new may belong to an upload that has not saved its row yet.
const sweepGraceMs = 60 * 60 * 1_000;

export const accountPhotoLifecycle: MemberLifecycleSource = {
  joined: () => undefined,
  suspended: () => undefined,
  left: () => undefined,
  // The next sweep removes the file, which no row names any more.
  accountDeleted(tx, accountId) {
    tx.delete(accountPhoto).where(eq(accountPhoto.accountId, accountId)).run();
  },
};

const invalidPhoto = () => new BadRequestException({ code: "INVALID_PROFILE_PHOTO" });
const photoNotFound = () => new NotFoundException({ code: "PROFILE_PHOTO_NOT_FOUND" });
const photoChanged = () => new ConflictException({ code: "ACCOUNT_PHOTO_CHANGED" });

type Row = typeof accountPhoto.$inferSelect;

function project(row: Row | undefined): AccountPhoto {
  return row
    ? { revision: row.revision, photoVersion: row.storageKey === null ? null : photoVersion(row.storageKey), preference: row.preference }
    : { revision: 0, photoVersion: null, preference: "skip" };
}

interface PhotoConfig {
  databasePath: string;
}

/**
 * The private photos of accounts, each a 320 px square WebP in a directory of their own beside the database.
 * A file is named by a random key that only its account's row holds; a file no row names is removed.
 */
@Injectable()
export class AccountPhotoService {
  private readonly directory: string;

  constructor(@Inject(DATABASE) private readonly db: Database, @Inject(APP_CONFIG) config: PhotoConfig) {
    this.directory = resolve(dirname(config.databasePath), "account-photos");
  }

  read(accountId: string): AccountPhoto {
    return project(this.row(this.db, accountId));
  }

  async image(accountId: string, version: unknown) {
    const key = this.row(this.db, accountId)?.storageKey;
    if (!key || photoVersion(key) !== version) throw photoNotFound();
    try {
      return await readFile(this.path(key));
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") throw photoNotFound();
      throw error;
    }
  }

  async upload(accountId: string, operationKey: string, query: z.infer<typeof accountPhotoUploadSchema>, data: unknown): Promise<AccountPhoto> {
    if (!Buffer.isBuffer(data) || data.length === 0) throw invalidPhoto();
    if (data.length > profilePhotoMaxBytes) throw new PayloadTooLargeException({ code: "PROFILE_PHOTO_TOO_LARGE" });
    const { expectedRevision, preference, ...crop } = query;
    const fingerprint = createHash("sha256").update(data).update(JSON.stringify([crop.x, crop.y, crop.size, preference, expectedRevision])).digest("hex");
    const original = this.replay(this.row(this.db, accountId), operationKey, fingerprint);
    if (original) return original;
    this.expect(this.row(this.db, accountId), expectedRevision);
    const { encoded } = await encodePhoto(data, { kind: "square", side: profilePhotoSide, crop }, invalidPhoto);
    const storageKey = randomUUID();
    await mkdir(this.directory, { recursive: true });
    await writeFile(this.path(storageKey), encoded, { flag: "wx" });
    let stored = false;
    try {
      const result = this.db.transaction((tx) => {
        const current = this.row(tx, accountId);
        // A concurrent retry stored the same photo first.
        const raced = this.replay(current, operationKey, fingerprint);
        if (raced) return { saved: raced, replaced: null };
        this.expect(current, expectedRevision);
        const values = { revision: expectedRevision + 1, storageKey, preference, operationKey, fingerprint };
        tx.insert(accountPhoto).values({ accountId, ...values }).onConflictDoUpdate({ target: accountPhoto.accountId, set: values }).run();
        stored = true;
        return { saved: project({ accountId, ...values }), replaced: current?.storageKey ?? null };
      }, { behavior: "immediate" });
      if (result.replaced) await this.discardQuietly(result.replaced);
      return result.saved;
    } finally {
      if (!stored) await this.discardQuietly(storageKey);
    }
  }

  prefer(accountId: string, { expectedRevision, preference }: z.infer<typeof accountPhotoPreferenceSchema>): AccountPhoto {
    return this.db.transaction((tx) => {
      const current = this.row(tx, accountId);
      this.expect(current, expectedRevision);
      if (!current?.storageKey) throw photoChanged();
      const values = { revision: expectedRevision + 1, preference, operationKey: null, fingerprint: null };
      tx.update(accountPhoto).set(values).where(eq(accountPhoto.accountId, accountId)).run();
      return project({ ...current, ...values });
    }, { behavior: "immediate" });
  }

  async remove(accountId: string, expectedRevision: number): Promise<AccountPhoto> {
    const { saved, removed } = this.db.transaction((tx) => {
      const current = this.row(tx, accountId);
      this.expect(current, expectedRevision);
      if (!current?.storageKey) throw photoChanged();
      const values = { revision: expectedRevision + 1, storageKey: null, preference: "skip" as const, operationKey: null, fingerprint: null };
      tx.update(accountPhoto).set(values).where(eq(accountPhoto.accountId, accountId)).run();
      return { saved: project({ ...current, ...values }), removed: current.storageKey };
    }, { behavior: "immediate" });
    await this.discardQuietly(removed);
    return saved;
  }

  // Removes the files that deleted accounts, restarts, and failed removals leave behind.
  async sweep(now = new Date()) {
    const names = await readdir(this.directory).catch((error: unknown) => {
      if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") return [];
      throw error;
    });
    for (const name of names) {
      const key = name.endsWith(".webp") ? name.slice(0, -5) : "";
      if (!z.uuid().safeParse(key).success) continue;
      try {
        if (now.getTime() - (await stat(this.path(key))).mtimeMs < sweepGraceMs) continue;
        if (!this.db.select({ id: accountPhoto.accountId }).from(accountPhoto).where(eq(accountPhoto.storageKey, key)).get()) {
          await rm(this.path(key), { force: true });
        }
      } catch {
        console.error("Folkstead could not remove an unused account photo file.");
      }
    }
  }

  private row(db: Pick<Database, "select">, accountId: string) {
    return db.select().from(accountPhoto).where(eq(accountPhoto.accountId, accountId)).get();
  }

  private replay(current: Row | undefined, operationKey: string, fingerprint: string) {
    if (current?.operationKey !== operationKey) return undefined;
    if (current.fingerprint !== fingerprint) throw new ConflictException({ code: "CREATE_OPERATION_CONFLICT" });
    return project(current);
  }

  // The revision is never reset, so a stale device cannot replace or restore a newer choice.
  private expect(current: Row | undefined, expectedRevision: number) {
    if ((current?.revision ?? 0) !== expectedRevision) throw photoChanged();
  }

  private path(storageKey: string) {
    return resolve(this.directory, storageKey + ".webp");
  }

  private async discardQuietly(storageKey: string) {
    try {
      await rm(this.path(storageKey), { force: true });
    } catch {
      console.error("Folkstead could not remove an account photo file.");
    }
  }
}

@Controller("api/account/photo")
@UseGuards(SessionGuard)
export class AccountPhotoController {
  constructor(@Inject(AccountPhotoService) private readonly photos: AccountPhotoService) {}

  @Get()
  read(@Req() request: Request) {
    return this.photos.read(platformAccount(request).id);
  }

  // Never stored, so a later account on this browser cannot be shown it.
  @Get("image")
  @Header("Cache-Control", "no-store")
  async image(@Req() request: Request, @Query("v") version: unknown) {
    return new StreamableFile(await this.photos.image(platformAccount(request).id, version), { type: "image/webp" });
  }

  @Put()
  upload(@Req() request: Request, @Query() query: unknown, @Body() data: unknown) {
    const parsed = accountPhotoUploadSchema.safeParse(query);
    if (!parsed.success) throw invalidPhoto();
    const { operationKey } = validation(createOperationSchema, { operationKey: request.get(createOperationHeader) });
    return this.photos.upload(platformAccount(request).id, operationKey, parsed.data, data);
  }

  @Patch()
  prefer(@Req() request: Request, @Body() body: unknown) {
    return this.photos.prefer(platformAccount(request).id, validation(accountPhotoPreferenceSchema, body));
  }

  @Delete()
  remove(@Req() request: Request, @Query() query: unknown) {
    return this.photos.remove(platformAccount(request).id, validation(accountPhotoRemovalSchema, query).expectedRevision);
  }
}
