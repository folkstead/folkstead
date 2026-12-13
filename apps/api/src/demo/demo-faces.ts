import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { inArray } from "drizzle-orm";
import { MembershipGuard } from "#platform/api";
import { membership } from "#platform/api/schema";
import { ProfilePhotoService } from "#members/api";
import type { AppDatabase } from "../db/database.js";

/**
 * The face file for each seeded person who has a photo. Val M, Leeanne K, Kamila P, Cheryl A, and Sue G keep their
 * initials, so the no-photo case stays visible. The same face is used in every community the person belongs to.
 */
export const demoFaces: Readonly<Record<string, string>> = {
  "Mary B": "mary-b.webp",
  "Kyle G": "kyle-g.webp",
  "Jan G": "jan-g.webp",
  "John C": "john-c.webp",
  "Debbie N": "debbie-n.webp",
  "Lisa M": "lisa-m.webp",
  "Dylan H": "dylan-h.webp",
  "Marisa B": "marisa-b.webp",
  "Debbie S": "debbie-s.webp",
  "Amber A": "amber-a.webp",
  "Suzy P": "suzy-p.webp",
  "Carol S": "carol-s.webp",
  "Tina H": "tina-h.webp",
  "Traci G": "traci-g.webp",
  "Caitlyn S": "caitlyn-s.webp",
  "Denise S": "denise-s.webp",
  "Diane J": "diane-j.webp",
  "Gloria C": "gloria-c.webp",
  "Julie W": "julie-w.webp",
  "Yuki S": "yuki-s.webp",
};

// Read from the working directory, as the migrations are.
export const demoFacesDirectory = resolve("apps/api/src/demo/faces");

async function readFace(directory: string, file: string) {
  try {
    return await readFile(join(directory, file));
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") return undefined;
    throw error;
  }
}

/**
 * Stores each listed person's face, centred, through the same path as a member's own upload, for every membership of
 * the seeded accounts. A missing file is skipped, so the seed works with initials until faces are bundled.
 */
export async function seedDemoFaces(db: AppDatabase, databasePath: string, accounts: ReadonlyMap<string, string>, directory = demoFacesDirectory) {
  const photos = new ProfilePhotoService(db, { databasePath }, new MembershipGuard(db));
  for (const [name, file] of Object.entries(demoFaces)) {
    const accountId = accounts.get(name);
    const face = accountId ? await readFace(directory, file) : undefined;
    if (!accountId || !face) continue;
    const memberships = db.select({ id: membership.id, communityId: membership.communityId }).from(membership)
      .where(inArray(membership.accountId, [accountId])).all();
    await photos.seed(memberships.map(({ id, communityId }) => ({ communityId, membershipId: id })), face);
  }
}
