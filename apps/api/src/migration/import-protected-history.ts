import type { Database } from "#platform/api";
import { importSyntheticMedia } from "./import-synthetic-media.js";
import type { SyntheticProtectedHistory } from "./protected-history-fixture.js";
import type { SyntheticCommunity } from "./synthetic-fixtures.js";

type ProtectedSource = SyntheticCommunity & Required<Pick<SyntheticCommunity, "chatHistory" | "meetupHistory">>;

export function importProtectedHistory(
  db: Pick<Database, "transaction">, databasePath: string, source: ProtectedSource, protection: SyntheticProtectedHistory, mode: "commit" | "dry-run",
) {
  return importSyntheticMedia(db, databasePath, { source, protection }, mode);
}
