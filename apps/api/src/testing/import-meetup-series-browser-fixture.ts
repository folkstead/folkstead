import { randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { and, eq } from "drizzle-orm";
import { membership, user } from "#platform/api/schema";
import { openDatabase } from "../db/database.js";
import { importIdentities } from "../migration/import-identities.js";
import { resolveImportedMeetupId } from "../migration/import-meetups.js";
import { meetupSeriesFixture } from "../migration/synthetic-meetups.js";

const directory = process.env.FOLKSTEAD_E2E_DATA_DIR;
if (!directory) throw new Error("Expected the browser suite's disposable database directory");
const resolved = realpathSync(directory);
if (dirname(resolved) !== realpathSync(tmpdir()) || !basename(resolved).startsWith("folkstead-e2e-")) {
  throw new Error("Expected a disposable browser fixture database");
}
const path = realpathSync(join(resolved, "folkstead.sqlite"));
if (dirname(path) !== resolved) throw new Error("Expected the database inside the browser fixture directory");

const { db, close } = openDatabase(path);
try {
  const viewer = db.select({ id: user.id }).from(user)
    .where(and(eq(user.email, "imported-series-viewer@example.test"), eq(user.status, "active"))).get();
  if (!viewer) throw new Error("Expected the browser's signed-in test account");
  const fixture = meetupSeriesFixture();
  const imported = importIdentities(db, fixture, "commit");
  if (imported.outcome !== "committed" || !imported.communityId) throw new Error("Synthetic series import did not commit");
  const { communityId } = imported;

  // Give the normal Playwright account a membership. The imported accounts stay staged.
  db.insert(membership).values({
    id: randomUUID(), communityId, accountId: viewer.id, displayName: "Browser fixture viewer",
    role: "member", createdAt: new Date(),
  }).run();
  const ids = [41, 43, 45].map((sourceId) => {
    const id = resolveImportedMeetupId(db, communityId, sourceId);
    if (!id) throw new Error("Expected the saved occurrence's ordinary Meetup link");
    return id;
  });
  console.log(JSON.stringify({ slug: fixture.slug, ids }));
} finally {
  close();
}
