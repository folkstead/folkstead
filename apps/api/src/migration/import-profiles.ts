import type { Database } from "#platform/api";
import { importSyntheticMedia } from "./import-synthetic-media.js";
import type { SyntheticCommunity } from "./synthetic-fixtures.js";
import type { SyntheticProfiles } from "./synthetic-profiles.js";

export function importProfiles(
  db: Pick<Database, "transaction">, databasePath: string, source: SyntheticCommunity, profiles: SyntheticProfiles, mode: "commit" | "dry-run",
) {
  return importSyntheticMedia(db, databasePath, { source, profiles }, mode);
}
