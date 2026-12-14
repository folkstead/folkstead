import { randomUUID } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { CommunityPhotoFiles } from "#platform/api";
import type { Database } from "#platform/api";
import { importIdentities } from "./import-identities.js";
import { prepareProfiles } from "./prepare-profiles.js";
import type { SyntheticCommunity } from "./synthetic-fixtures.js";
import type { SyntheticProfiles } from "./synthetic-profiles.js";

/** Stages generated photo bytes beside the isolated database before its synchronous transaction. */
export async function importProfiles(
  db: Pick<Database, "transaction">, databasePath: string, source: SyntheticCommunity, fixture: SyntheticProfiles, mode: "commit" | "dry-run",
) {
  const prepared = await prepareProfiles(source, fixture);
  const communityId = randomUUID();
  const photoKeys = new Map<number, string>();
  const staged = { communityId, prepared, photoKeys };
  const photosRoot = resolve(dirname(databasePath), "profile-photos");
  const scope = resolve(photosRoot, communityId);
  if (dirname(scope) !== photosRoot) throw new Error("Invalid synthetic photo directory");
  const files = new CommunityPhotoFiles(databasePath, "profile-photos", () => new Error("Missing synthetic profile photo"));
  let ownsScope = false;
  let committed = false;
  try {
    if (!prepared.fatal && prepared.photos.length > 0) {
      try {
        await mkdir(photosRoot, { recursive: true });
        await mkdir(scope);
        ownsScope = true;
        for (const { memberId, encoded } of prepared.photos) photoKeys.set(memberId, await files.store(communityId, encoded));
      } catch {
        prepared.issues.push({ reason: "profile-photo-stage-failed" });
        prepared.fatal = true;
      }
    }
    const report = importIdentities(db, source, mode, staged);
    committed = report.outcome === "committed";
    return report;
  } finally {
    // A failed write can leave a partial file with a key that store() never returned.
    if (ownsScope && !committed) await rm(scope, { recursive: true, force: true });
  }
}
