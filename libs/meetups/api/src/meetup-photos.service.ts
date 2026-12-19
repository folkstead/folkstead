import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, desc, eq, isNull } from "drizzle-orm";
import { canAdminister } from "#contracts/community";
import type { CreateChatReport } from "#contracts/chat-reports";
import type { MeetupPhoto, MeetupPhotos } from "#contracts/meetup-photo";
import { MEETUP_PHOTO_REPORTS, MESSAGE_PHOTOS } from "#messaging/api";
import type { MeetupPhotoReports, MessagePhotos } from "#messaging/api";
import { activeCommunityAccount, activeCommunityMember, CommunityWakeups, DATABASE, featureEnabled, missingCommunity, recordCommunityActivity, requireFeature } from "#platform/api";
import type { Database } from "#platform/api";
import { MEETUP_CHAT } from "./meetup-chat.js";
import type { MeetupChat } from "./meetup-chat.js";
import { community, membership, user } from "#platform/api/schema";
import { meetup, meetupPhoto } from "./schema.js";

type ReadDatabase = Pick<Database, "select">;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Meetup = typeof meetup.$inferSelect;
type Member = typeof membership.$inferSelect;

export const missingMeetupPhoto = () => new NotFoundException({ code: "MEETUP_PHOTO_NOT_FOUND" });
const notStarted = () => new ConflictException({ code: "MEETUP_PHOTOS_NOT_STARTED" });
const uploadsClosed = () => new ConflictException({ code: "MEETUP_PHOTOS_UPLOADS_CLOSED" });

function started(row: Meetup, now: Date) {
  return row.status === "confirmed" && row.startAt <= now;
}

function invited(row: Meetup, member: Member) {
  // Ordinary Meetups invite the community before the start, regardless of RSVP.
  return row.organizerId === member.id || member.createdAt <= row.startAt;
}

function canModerate(row: Meetup, member: Member) {
  return row.organizerId === member.id || canAdminister(member.role);
}

function viewer(db: ReadDatabase, accountId: string, communityId: string) {
  return db.select({ community, member: membership }).from(membership)
    .innerJoin(community, eq(community.id, membership.communityId))
    .innerJoin(user, eq(user.id, membership.accountId))
    .where(and(eq(membership.communityId, communityId), activeCommunityAccount(accountId))).get();
}

const galleryScope = (communityId: string, meetupId: string) =>
  and(eq(meetupPhoto.communityId, communityId), eq(meetupPhoto.meetupId, meetupId));

function photoRow(db: ReadDatabase, communityId: string, meetupId: string, photoId: string) {
  return db.select().from(meetupPhoto).where(and(galleryScope(communityId, meetupId), eq(meetupPhoto.id, photoId))).get();
}

@Injectable()
export class MeetupPhotosService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(MESSAGE_PHOTOS) private readonly photos: MessagePhotos,
    @Inject(MEETUP_PHOTO_REPORTS) private readonly reports: MeetupPhotoReports,
    @Inject(MEETUP_CHAT) private readonly chat: MeetupChat,
    @Inject(CommunityWakeups) private readonly wakeups: CommunityWakeups,
  ) {}

  list(accountId: string, communityId: string, meetupId: string): MeetupPhotos {
    return this.db.transaction((tx) => {
      const { row, member } = this.access(tx, accountId, communityId, meetupId);
      const hasStarted = started(row, new Date());
      return {
        started: hasStarted,
        uploadsOpen: hasStarted && row.photosOpen,
        canManageUploads: hasStarted && row.organizerId === member.id,
        items: hasStarted ? this.gallery(tx, row, member) : [],
      };
    });
  }

  async upload(accountId: string, communityId: string, meetupId: string, key: string, consent: boolean, data: unknown) {
    // A retry that returns the same photo publishes nothing, so it wakes nobody.
    let published = false;
    const uploadAccess = (db: ReadDatabase) => {
      const { row, member } = this.access(db, accountId, communityId, meetupId);
      if (!started(row, new Date())) throw notStarted();
      if (!consent) throw new BadRequestException({ code: "MEETUP_PHOTO_CONSENT_REQUIRED" });
      return member;
    };
    const photo = await this.photos.upload(communityId, "meetup", key, data, uploadAccess, {
      scope: meetupId,
      replay: (db, id) => {
        if (!photoRow(db, communityId, meetupId, id) || !this.photos.size(db, communityId, id)) {
          throw new ConflictException({ code: "MEETUP_PHOTO_REMOVED" });
        }
      },
      publish: (tx, uploaderId, id, now) => {
        const { row } = this.access(tx, accountId, communityId, meetupId);
        if (!started(row, now)) throw notStarted();
        if (!row.photosOpen) throw uploadsClosed();
        const live = tx.select({ uploaderId: meetupPhoto.uploaderId }).from(meetupPhoto)
          .where(and(galleryScope(communityId, meetupId), isNull(meetupPhoto.removedAt))).all();
        if (live.length >= 100 || live.filter((photo) => photo.uploaderId === uploaderId).length >= 10) {
          throw new ConflictException({ code: "MEETUP_PHOTO_LIMIT" });
        }
        this.photos.claim(tx, "meetup", communityId, uploaderId, id, id);
        tx.insert(meetupPhoto).values({ id, communityId, meetupId, uploaderId, createdAt: now }).run();
        published = true;
      },
    });
    if (published) this.wakeups.notify(communityId, "meetups");
    return photo;
  }

  read(accountId: string, communityId: string, meetupId: string, photoId: string) {
    return this.photos.read(communityId, (db) => this.visible(db, accountId, communityId, meetupId, photoId)?.id);
  }

  reportPreview(accountId: string, communityId: string, meetupId: string, photoId: string) {
    return this.db.transaction((tx) => {
      const photo = this.visible(tx, accountId, communityId, meetupId, photoId);
      if (!photo) throw missingMeetupPhoto();
      return this.reports.preview(tx, communityId, photo);
    });
  }

  report(accountId: string, communityId: string, meetupId: string, photoId: string, key: string, input: CreateChatReport) {
    return this.db.transaction((tx) => {
      const photo = this.visible(tx, accountId, communityId, meetupId, photoId);
      if (!photo) throw missingMeetupPhoto();
      return this.reports.submit(tx, communityId, photo, key, input);
    }, { behavior: "immediate" });
  }

  setUploads(accountId: string, communityId: string, meetupId: string, open: boolean, expectedOpen: boolean) {
    const changed = this.db.transaction((tx) => {
      const { row, member } = this.access(tx, accountId, communityId, meetupId);
      if (row.organizerId !== member.id) throw missingMeetupPhoto();
      if (!started(row, new Date())) throw notStarted();
      if (row.photosOpen === open) return false;
      if (row.photosOpen !== expectedOpen) throw new ConflictException({ code: "MEETUP_PHOTOS_UPLOADS_CHANGED" });
      tx.update(meetup).set({ photosOpen: open }).where(and(eq(meetup.id, meetupId), eq(meetup.communityId, communityId))).run();
      return true;
    }, { behavior: "immediate" });
    if (changed) this.wakeups.notify(communityId, "meetups");
    return { open };
  }

  async remove(accountId: string, communityId: string, meetupId: string, photoId: string, reason?: string) {
    const { removed, cardsChanged } = this.db.transaction((tx) => {
      const { row, member } = this.access(tx, accountId, communityId, meetupId, true);
      const target = photoRow(tx, communityId, meetupId, photoId);
      const now = new Date();
      if (!started(row, now) || !target || (target.uploaderId !== member.id && !canModerate(row, member))) throw missingMeetupPhoto();
      if (target.removedAt) return { removed: false, cardsChanged: false };
      tx.update(meetupPhoto).set({ removedAt: now }).where(and(galleryScope(communityId, meetupId), eq(meetupPhoto.id, photoId))).run();
      this.photos.release(tx, communityId, photoId, now);
      recordCommunityActivity(tx, {
        communityId, actorId: member.id, subjectId: target.uploaderId, kind: "meetup-photo-removed",
        ...(reason ? { reason } : {}),
      }, now);
      return { removed: true, cardsChanged: this.chat.meetupPhotoChanged(tx, communityId, photoId) };
    }, { behavior: "immediate" });
    if (cardsChanged) this.chat.wake(communityId);
    if (removed) this.wakeups.notify(communityId, "meetups");
    await this.photos.sweep();
  }

  /** Cancelling withdraws the album even while the feature is off. Reported files follow the report's expiry. */
  withdraw(tx: Transaction, communityId: string, meetupId: string, now: Date) {
    const photos = tx.update(meetupPhoto).set({ removedAt: now })
      .where(and(galleryScope(communityId, meetupId), isNull(meetupPhoto.removedAt))).returning({ id: meetupPhoto.id }).all();
    for (const { id } of photos) this.photos.release(tx, communityId, id, now);
  }

  sweep() {
    return this.photos.sweep();
  }

  visible(db: ReadDatabase, accountId: string, communityId: string, meetupId: string, id: string) {
    const access = viewer(db, accountId, communityId);
    if (!access || !featureEnabled(access.community, "meetup-photos")) return undefined;
    const row = db.select().from(meetup).where(and(eq(meetup.communityId, communityId), eq(meetup.id, meetupId))).get();
    if (!row || !started(row, new Date()) || !invited(row, access.member)) return undefined;
    const photo = this.activePhotos(db, row, id).get();
    const size = photo && this.photos.size(db, communityId, photo.id);
    if (!photo || !size) return undefined;
    return { ...photo, ...size, title: row.title, memberId: access.member.id };
  }

  private gallery(db: ReadDatabase, row: Meetup, member: Member): MeetupPhoto[] {
    return this.activePhotos(db, row).orderBy(desc(meetupPhoto.createdAt), desc(meetupPhoto.id)).all().flatMap((photo) => {
      const size = this.photos.size(db, row.communityId, photo.id);
      if (!size) return [];
      const isOwn = photo.uploaderId === member.id;
      return [{
        id: photo.id, displayName: photo.displayName, createdAt: photo.createdAt.toISOString(), ...size, isOwn,
        canRemove: isOwn || canModerate(row, member),
      }];
    });
  }

  private activePhotos(db: ReadDatabase, { communityId, id }: Meetup, photoId?: string) {
    return db.select({
      id: meetupPhoto.id, createdAt: meetupPhoto.createdAt, uploaderId: meetupPhoto.uploaderId, displayName: membership.displayName,
    }).from(meetupPhoto).innerJoin(membership, and(eq(meetupPhoto.communityId, membership.communityId), eq(meetupPhoto.uploaderId, membership.id)))
      .innerJoin(user, eq(user.id, membership.accountId))
      .where(and(galleryScope(communityId, id), isNull(meetupPhoto.removedAt), photoId ? eq(meetupPhoto.id, photoId) : undefined, activeCommunityMember()));
  }

  private access(db: ReadDatabase, accountId: string, communityId: string, meetupId: string, moderation = false) {
    const access = viewer(db, accountId, communityId);
    if (!access) throw missingCommunity();
    requireFeature(access.community, "meetup-photos");
    const row = db.select().from(meetup).where(and(eq(meetup.communityId, communityId), eq(meetup.id, meetupId))).get();
    if (!row || (!invited(row, access.member) && !(moderation && canModerate(row, access.member)))) throw missingMeetupPhoto();
    return { row, member: access.member };
  }
}
