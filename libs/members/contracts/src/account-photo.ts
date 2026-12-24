import { z } from "zod";
import { photoVersionSchema, profilePhotoCropSchema } from "#contracts/profile-photo";

// Whether to offer a copy to a future community. It never grants anyone access to this photo.
const preference = z.enum(["community", "skip"]);
const revision = z.number().int().nonnegative();
const queryRevision = z.string().regex(/^\d{1,9}$/).transform(Number);

export const accountPhotoSchema = z.strictObject({ revision, photoVersion: photoVersionSchema.nullable(), preference });
export const accountPhotoUploadSchema = profilePhotoCropSchema.extend({ preference, expectedRevision: queryRevision });
export const accountPhotoPreferenceSchema = z.strictObject({ expectedRevision: revision, preference });
export const accountPhotoRemovalSchema = z.strictObject({ expectedRevision: queryRevision });
export type AccountPhoto = z.infer<typeof accountPhotoSchema>;
