import { Inject, Injectable } from "@nestjs/common";
import { and, eq } from "drizzle-orm";
import type { ChatShareable, ChatShareViewer } from "#messaging/api";
import { missingMeetupPhoto, MeetupPhotosService } from "./meetup-photos.service.js";
import { meetupPhoto } from "./schema.js";

type ReadDatabase = Parameters<ChatShareable<"meetup-photo">["shared"]>[0];

@Injectable()
export class MeetupPhotosShareable implements ChatShareable<"meetup-photo"> {
  readonly kind = "meetup-photo";

  constructor(@Inject(MeetupPhotosService) private readonly gallery: MeetupPhotosService) {}

  requireShareable(db: ReadDatabase, viewer: ChatShareViewer, photoId: string) {
    if (!this.shared(db, viewer, photoId)) throw missingMeetupPhoto();
  }

  shared(db: ReadDatabase, { accountId, community }: ChatShareViewer, photoId: string) {
    const item = db.select({ meetupId: meetupPhoto.meetupId }).from(meetupPhoto)
      .where(and(eq(meetupPhoto.communityId, community.id), eq(meetupPhoto.id, photoId))).get();
    if (!item) return null;
    const photo = this.gallery.visible(db, accountId, community.id, item.meetupId, photoId);
    return photo ? { available: true as const, id: photo.id, meetupId: item.meetupId, title: photo.title, width: photo.width, height: photo.height } : null;
  }
}
