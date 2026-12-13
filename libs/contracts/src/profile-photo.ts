import { z } from "zod";

export const profilePhotoMaxBytes = 8 * 1024 * 1024;
/** Profile photos are stored as a square this many pixels on a side. */
export const profilePhotoSide = 320;

/** A short hash of the photo's storage key. A new photo has a new version, so its address changes. */
export const photoVersionSchema = z.string().regex(/^[0-9a-f]{16}$/);

const fraction = z.string().trim().min(1).transform(Number).pipe(z.number().finite());

/** The square to keep, from the query string. `x` and `y` are fractions of the upright image's width and height; `size` is a fraction of its shorter side. */
export const profilePhotoCropSchema = z.strictObject({
  x: fraction.pipe(z.number().min(0).max(1)),
  y: fraction.pipe(z.number().min(0).max(1)),
  size: fraction.pipe(z.number().gt(0).max(1)),
});

export type ProfilePhotoCrop = z.infer<typeof profilePhotoCropSchema>;

export const profilePhotoSchema = z.strictObject({ photoVersion: photoVersionSchema });
export type ProfilePhoto = z.infer<typeof profilePhotoSchema>;

/** One pixel of slack for rounding. */
const slack = 1;

/** The square in pixels, or undefined when it does not fit inside the image. */
export function cropRectangle(crop: ProfilePhotoCrop, width: number, height: number) {
  const side = Math.max(1, Math.min(Math.round(crop.size * Math.min(width, height)), width, height));
  const left = crop.x * width;
  const top = crop.y * height;
  if (left + side > width + slack || top + side > height + slack) return undefined;
  return {
    left: Math.max(0, Math.min(Math.round(left), width - side)),
    top: Math.max(0, Math.min(Math.round(top), height - side)),
    side,
  };
}
