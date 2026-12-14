import { z } from "zod";

export const meetupPhotoConsentHeader = "x-photo-consent";

export const meetupPhotoSchema = z.strictObject({
  id: z.uuid(),
  displayName: z.string(),
  createdAt: z.iso.datetime(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  canRemove: z.boolean(),
  isOwn: z.boolean(),
});
export type MeetupPhoto = z.infer<typeof meetupPhotoSchema>;

export const meetupPhotosSchema = z.strictObject({
  started: z.boolean(),
  uploadsOpen: z.boolean(),
  canManageUploads: z.boolean(),
  items: z.array(meetupPhotoSchema),
});
export type MeetupPhotos = z.infer<typeof meetupPhotosSchema>;

export const updateMeetupPhotoUploadsSchema = z.strictObject({ open: z.boolean(), expectedOpen: z.boolean() });
export const removeMeetupPhotoSchema = z.strictObject({ reason: z.string().trim().max(500).optional() });

export const meetupPhotoCardSchema = z.discriminatedUnion("available", [
  z.strictObject({ available: z.literal(false) }),
  z.strictObject({ available: z.literal(true), id: z.uuid(), meetupId: z.uuid(), title: z.string(), width: z.number().int().positive(), height: z.number().int().positive() }),
]);
export type MeetupPhotoCard = z.infer<typeof meetupPhotoCardSchema>;

export const meetupPhotosPath = (communityId: string, meetupId: string) => `/api/communities/${communityId}/meetups/${meetupId}/photos`;
export const meetupPhotoContentPath = (communityId: string, meetupId: string, photoId: string) => `${meetupPhotosPath(communityId, meetupId)}/${photoId}/content`;
