import { createHash, randomUUID } from "node:crypto";
import { BadRequestException, ConflictException, HttpException, Inject, Injectable, NotFoundException, PayloadTooLargeException } from "@nestjs/common";
import { and, eq, ne } from "drizzle-orm";
import sharp from "sharp";
import { profilePhotoMaxBytes, profilePhotoSide } from "#contracts/profile-photo";
import type { ProfilePhoto, ProfilePhotoCrop } from "#contracts/profile-photo";
import { activeCommunityMember, APP_CONFIG, CommunityPhotoFiles, DATABASE, encodePhoto, MembershipGuard, missingCommunity, photoVersion, recordCommunityActivity } from "#platform/api";
import type { Database } from "#platform/api";
import { memberPhoto, memberPhotoRemoval, memberReminder, membership, user } from "#platform/api/schema";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

function invalidPhoto() {
  return new BadRequestException({ code: "INVALID_PROFILE_PHOTO" });
}

function photoNotFound() {
  return new NotFoundException({ code: "PROFILE_PHOTO_NOT_FOUND" });
}

interface PhotoConfig {
  databasePath: string;
}

/** The profile photos of a community's members: one for each membership, stored as a 320 px square WebP beside the database. */
@Injectable()
export class ProfilePhotoService {
  private readonly files: CommunityPhotoFiles;

  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(APP_CONFIG) config: PhotoConfig,
    @Inject(MembershipGuard) private readonly memberships: MembershipGuard,
  ) {
    this.files = new CommunityPhotoFiles(config.databasePath, "profile-photos", photoNotFound);
  }

  // Sets the caller's own photo. The operation key makes a retry return the same photo.
  async upload(accountId: string, communityId: string, operationKey: string, crop: ProfilePhotoCrop, data: unknown): Promise<ProfilePhoto> {
    const member = this.memberships.require(accountId, communityId).membership;
    if (!Buffer.isBuffer(data) || data.length === 0) throw invalidPhoto();
    if (data.length > profilePhotoMaxBytes) throw new PayloadTooLargeException({ code: "PROFILE_PHOTO_TOO_LARGE" });
    return this.save(communityId, member.id, operationKey, data, crop);
  }

  // Stores one face for each of the demo seed's memberships, cropped to the centre, even while a member is suspended.
  // The image is encoded once. Only the seed calls this.
  async seed(targets: readonly { communityId: string; membershipId: string }[], data: Buffer) {
    const { width = 0, height = 0, orientation = 1 } = await sharp(data).metadata();
    const [across, down] = orientation >= 5 ? [height, width] : [width, height];
    const side = Math.min(across, down);
    const crop = { x: across > 0 ? (across - side) / 2 / across : 0, y: down > 0 ? (down - side) / 2 / down : 0, size: 1 };
    const { encoded } = await encodePhoto(data, { kind: "square", side: profilePhotoSide, crop }, invalidPhoto);
    await Promise.all(targets.map(({ communityId, membershipId }) =>
      this.place(communityId, membershipId, randomUUID(), encoded, this.fingerprint(membershipId, data, crop), true)));
  }

  // Tied to the membership, so the same picture in two communities leaves nothing matching between their rows.
  private fingerprint(membershipId: string, data: Buffer, crop: ProfilePhotoCrop) {
    return createHash("sha256").update(membershipId).update(data).update(JSON.stringify([crop.x, crop.y, crop.size])).digest("hex");
  }

  private async save(communityId: string, membershipId: string, operationKey: string, data: Buffer, crop: ProfilePhotoCrop): Promise<ProfilePhoto> {
    const fingerprint = this.fingerprint(membershipId, data, crop);
    const original = this.replay(this.db, membershipId, operationKey, fingerprint);
    if (original) return original;
    const { encoded } = await encodePhoto(data, { kind: "square", side: profilePhotoSide, crop }, invalidPhoto);
    return this.place(communityId, membershipId, operationKey, encoded, fingerprint, false);
  }

  private replay(db: Pick<Database, "select">, membershipId: string, operationKey: string, fingerprint: string) {
    const current = db.select().from(memberPhoto).where(eq(memberPhoto.membershipId, membershipId)).get();
    if (current?.operationKey !== operationKey) return undefined;
    if (current.fingerprint !== fingerprint) throw new ConflictException({ code: "CREATE_OPERATION_CONFLICT" });
    return { photoVersion: photoVersion(current.storageKey) };
  }

  // Writes the file, then the row, and removes whichever file the change leaves behind.
  private async place(communityId: string, membershipId: string, operationKey: string, encoded: Buffer, fingerprint: string, seeding: boolean): Promise<ProfilePhoto> {
    const storageKey = await this.files.store(communityId, encoded);
    try {
      const result = this.db.transaction((tx) => {
        const active = tx.select({ id: membership.id }).from(membership).innerJoin(user, eq(user.id, membership.accountId)).where(and(
          eq(membership.communityId, communityId), eq(membership.id, membershipId), seeding ? ne(membership.status, "revoked") : activeCommunityMember(),
        )).get();
        if (!active) throw missingCommunity();
        // A concurrent retry stored the same photo first.
        const raced = this.replay(tx, membershipId, operationKey, fingerprint);
        if (raced) return { ...raced, replaced: undefined, stored: false };
        const replaced = tx.select({ storageKey: memberPhoto.storageKey }).from(memberPhoto).where(eq(memberPhoto.membershipId, membershipId)).get()?.storageKey;
        const values = { communityId, storageKey, operationKey, fingerprint, updatedAt: new Date() };
        tx.insert(memberPhoto).values({ membershipId, ...values }).onConflictDoUpdate({ target: memberPhoto.membershipId, set: values }).run();
        if (!seeding) {
          recordCommunityActivity(tx, { communityId, kind: "photo-changed", actorId: membershipId, subjectId: membershipId }, values.updatedAt);
          tx.update(memberReminder).set({ pending: false }).where(and(
            eq(memberReminder.communityId, communityId), eq(memberReminder.membershipId, membershipId),
            eq(memberReminder.kind, "profile-photo"), eq(memberReminder.pending, true),
          )).run();
        }
        return { photoVersion: photoVersion(storageKey), replaced, stored: true };
      }, { behavior: "immediate" });
      if (!result.stored) {
        await this.files.discard(communityId, storageKey);
      } else if (result.replaced) {
        await this.discardQuietly(communityId, result.replaced);
      }
      return { photoVersion: result.photoVersion };
    } catch (error) {
      await this.files.discard(communityId, storageKey);
      throw error;
    }
  }

  // Removes the caller's own photo. Removing a photo that is already gone also succeeds.
  async remove(accountId: string, communityId: string) {
    const removed = this.db.transaction((tx) => {
      const { membership: member } = this.memberships.require(accountId, communityId);
      const scope = and(eq(memberPhoto.communityId, communityId), eq(memberPhoto.membershipId, member.id));
      const current = tx.delete(memberPhoto).where(scope).returning({ storageKey: memberPhoto.storageKey }).get();
      if (current) recordCommunityActivity(tx, { communityId, kind: "photo-changed", actorId: member.id, subjectId: member.id });
      return current?.storageKey;
    }, { behavior: "immediate" });
    if (removed) await this.discardQuietly(communityId, removed);
  }

  queueRemoval(tx: Transaction, communityId: string, membershipId: string) {
    const removed = tx.delete(memberPhoto).where(and(
      eq(memberPhoto.communityId, communityId), eq(memberPhoto.membershipId, membershipId),
    )).returning({ storageKey: memberPhoto.storageKey }).get();
    if (removed) tx.insert(memberPhotoRemoval).values({ communityId, storageKey: removed.storageKey }).run();
    return removed?.storageKey;
  }

  async sweepRemoved(storageKey?: string) {
    const due = this.db.select().from(memberPhotoRemoval)
      .where(storageKey ? eq(memberPhotoRemoval.storageKey, storageKey) : undefined).all();
    for (const photo of due) {
      try {
        await this.files.discard(photo.communityId, photo.storageKey);
        this.db.delete(memberPhotoRemoval).where(eq(memberPhotoRemoval.storageKey, photo.storageKey)).run();
      } catch {
        console.error("Folkstead could not remove a former member’s profile photo file.");
      }
    }
  }

  // The image of an active member, only for an active member of the same community. Every refusal looks like a missing photo.
  async read(accountId: string, communityId: string, membershipId: string) {
    try {
      this.memberships.require(accountId, communityId);
      const photo = this.activePhoto(communityId, membershipId);
      if (!photo) throw photoNotFound();
      const image = await this.files.read(communityId, photo.storageKey);
      this.memberships.require(accountId, communityId);
      if (this.activePhoto(communityId, membershipId)?.storageKey !== photo.storageKey) throw photoNotFound();
      return image;
    } catch (error) {
      if (error instanceof HttpException && !(error instanceof NotFoundException)) throw error;
      if (error instanceof NotFoundException) throw photoNotFound();
      throw error;
    }
  }

  private activePhoto(communityId: string, membershipId: string) {
    return this.db.select({ storageKey: memberPhoto.storageKey }).from(memberPhoto)
      .innerJoin(membership, and(eq(membership.id, memberPhoto.membershipId), eq(membership.communityId, memberPhoto.communityId)))
      .innerJoin(user, eq(user.id, membership.accountId)).where(and(
        eq(memberPhoto.communityId, communityId), eq(memberPhoto.membershipId, membershipId), activeCommunityMember(),
      )).get();
  }

  // A file left behind is harmless to members; the row already says what the photo is.
  private async discardQuietly(communityId: string, storageKey: string) {
    try {
      await this.files.discard(communityId, storageKey);
    } catch {
      console.error("Folkstead could not remove a profile photo file.");
    }
  }
}
