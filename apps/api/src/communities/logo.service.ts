import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { z } from "zod";
import { noCommunityLogoVersion } from "../../../../libs/contracts/src/community.js";
import { APP_CONFIG } from "../config.js";
import type { AppConfig } from "../config.js";
import { DATABASE } from "../db/database.js";
import type { AppDatabase } from "../db/database.js";
import { communityLogo } from "../db/schema.js";
import { MembershipGuard } from "./membership.guard.js";

export const logoMaxBytes = 2 * 1024 * 1024;

export function communityLogoVersion(storageKey: string) {
  return createHash("sha256").update(storageKey).digest("hex").slice(0, 16);
}

const imageTypes = new Map([["image/png", "png"], ["image/jpeg", "jpeg"], ["image/webp", "webp"]]);
const maxDimension = 2048;

function notFound() {
  return new NotFoundException({ code: "LOGO_NOT_FOUND" });
}

function invalidImage() {
  return new BadRequestException({ code: "INVALID_LOGO" });
}

async function encode(data: unknown, mime: string | undefined) {
  const format = imageTypes.get(mime ?? "");
  if (!format || !Buffer.isBuffer(data) || data.length === 0 || data.length > logoMaxBytes) throw invalidImage();
  try {
    const image = sharp(data, { failOn: "warning", limitInputPixels: maxDimension * maxDimension });
    const metadata = await image.metadata();
    if (metadata.format !== format || metadata.width > maxDimension || metadata.height > maxDimension || (metadata.pages ?? 1) > 1) {
      throw invalidImage();
    }
    return await image.rotate().webp({ quality: 85 }).toBuffer();
  } catch {
    throw invalidImage();
  }
}

@Injectable()
export class LogoService {
  private readonly directory: string;

  constructor(
    @Inject(DATABASE) private readonly db: AppDatabase,
    @Inject(APP_CONFIG) config: AppConfig,
    @Inject(MembershipGuard) private readonly memberships: MembershipGuard,
  ) {
    this.directory = resolve(dirname(config.databasePath), "logos");
  }

  async upload(accountId: string, communityId: string, data: unknown, mime: string | undefined, expectedVersion?: string) {
    this.memberships.require(accountId, communityId, "owner");
    const encoded = await encode(data, mime);
    await mkdir(this.directory, { recursive: true });
    const storageKey = randomUUID();
    const file = resolve(this.directory, storageKey + ".webp");
    const where = eq(communityLogo.communityId, communityId);
    let previous: string | undefined;
    try {
      await writeFile(file, encoded, { flag: "wx" });
      previous = this.db.transaction((tx) => {
        const access = this.memberships.require(accountId, communityId, "owner");
        const old = tx.select({ storageKey: communityLogo.storageKey }).from(communityLogo).where(where).get();
        if (expectedVersion !== undefined && expectedVersion !== (old ? communityLogoVersion(old.storageKey) : noCommunityLogoVersion)) {
          throw new ConflictException({ code: "COMMUNITY_LOGO_CONFLICT" });
        }
        const { id: uploaderId } = access.membership;
        tx.insert(communityLogo).values({ communityId, storageKey, uploaderId }).onConflictDoUpdate({
          target: communityLogo.communityId, set: { storageKey, uploaderId },
        }).run();
        return old?.storageKey;
      }, { behavior: "immediate" });
    } catch (error) {
      // Existing paths are never overwritten or removed on a key collision.
      if (!(error && typeof error === "object" && "code" in error && error.code === "EEXIST")) {
        await this.remove(file);
      }
      throw error;
    }
    if (previous && z.uuid().safeParse(previous).success) {
      await this.remove(resolve(this.directory, previous + ".webp"));
    }
  }

  async read(accountId: string, communityId: string) {
    this.memberships.require(accountId, communityId);
    const where = eq(communityLogo.communityId, communityId);
    const file = this.db.select().from(communityLogo).where(where).get();
    if (!file || !z.uuid().safeParse(file.storageKey).success) throw notFound();
    try {
      const image = await readFile(resolve(this.directory, file.storageKey + ".webp"));
      this.memberships.require(accountId, communityId);
      return image;
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") throw notFound();
      throw error;
    }
  }

  private async remove(file: string) {
    try {
      await rm(file, { force: true });
    } catch {
      console.error("Folkstead could not remove a superseded logo file.");
    }
  }
}
