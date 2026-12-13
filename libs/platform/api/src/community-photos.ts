import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import sharp from "sharp";
import { z } from "zod";
import { cropRectangle } from "#contracts/profile-photo";
import type { ProfilePhotoCrop } from "#contracts/profile-photo";

const formats = new Set(["jpeg", "png", "webp"]);
// Phone cameras reach about 50 megapixels; anything past this is refused before it is decoded.
const maxInputPixels = 100_000_000;

export type PhotoShape =
  | { kind: "fit"; maxSide: number }
  | { kind: "square"; side: number; crop: ProfilePhotoCrop };

// Decodes a JPEG, PNG, or WebP image with one page, turns it upright, drops every piece of metadata, and re-encodes it as WebP.
// A "fit" photo is no larger than `maxSide` on either side and is never enlarged; a "square" photo is the cropped square at `side` pixels.
// Every refusal throws what `invalid` makes.
export async function encodePhoto(data: Buffer, shape: PhotoShape, invalid: () => Error) {
  try {
    const image = sharp(data, { failOn: "warning", limitInputPixels: maxInputPixels });
    const metadata = await image.metadata();
    if (!metadata.format || !formats.has(metadata.format) || (metadata.pages ?? 1) > 1) throw invalid();
    const upright = image.rotate();
    if (shape.kind === "fit") {
      const { data: encoded, info } = await upright
        .resize({ width: shape.maxSide, height: shape.maxSide, fit: "inside", withoutEnlargement: true })
        .webp({ quality: 82 }).toBuffer({ resolveWithObject: true });
      return { encoded, width: info.width, height: info.height };
    }
    const turned = (metadata.orientation ?? 1) >= 5;
    const rectangle = cropRectangle(shape.crop, (turned ? metadata.height : metadata.width) ?? 0, (turned ? metadata.width : metadata.height) ?? 0);
    if (!rectangle) throw invalid();
    const { data: encoded, info } = await upright
      .extract({ left: rectangle.left, top: rectangle.top, width: rectangle.side, height: rectangle.side })
      .resize({ width: shape.side, height: shape.side, fit: "fill" })
      .webp({ quality: 82 }).toBuffer({ resolveWithObject: true });
    return { encoded, width: info.width, height: info.height };
  } catch {
    throw invalid();
  }
}

// The files of one kind of community photo, beside the database in one directory for each community, named by a random key.
export class CommunityPhotoFiles {
  private readonly directory: string;

  constructor(databasePath: string, directoryName: string, private readonly notFound: () => Error) {
    this.directory = resolve(dirname(databasePath), directoryName);
  }

  private path(communityId: string, storageKey: string) {
    if (!z.uuid().safeParse(communityId).success || !z.uuid().safeParse(storageKey).success) throw this.notFound();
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
      if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") throw this.notFound();
      throw error;
    }
  }

  async discard(communityId: string, storageKey: string) {
    await rm(this.path(communityId, storageKey), { force: true });
  }
}

/** A short hash of a photo's storage key; a new photo has a new version, so its address changes. */
export function photoVersion(storageKey: string) {
  return createHash("sha256").update(storageKey).digest("hex").slice(0, 16);
}
