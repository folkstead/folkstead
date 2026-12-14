import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { openDatabase } from "../db/database.js";
import { chatHistoryFixture, crewHistoryFixture } from "./chat-history-fixture.js";
import { crewMediaFixture } from "./crew-media-fixture.js";
import { importIdentities } from "./import-identities.js";
import { importSyntheticMedia } from "./import-synthetic-media.js";
import { protectedHistoryFixture } from "./protected-history-fixture.js";
import { crewDemoFixture, identityFixture } from "./synthetic-fixtures.js";
import { meetupCrewDemoFixture, meetupHistoryFixture, meetupSeriesFixture } from "./synthetic-meetups.js";
import { profileHistoryFixture } from "./synthetic-profiles.js";

const fixtures = {
  identities: identityFixture, "crew-demo": crewDemoFixture, meetups: meetupHistoryFixture, "meetups-crew-demo": meetupCrewDemoFixture,
  "meetup-series": meetupSeriesFixture,
  "chat-history": chatHistoryFixture, "crew-history": crewHistoryFixture,
};
const mediaFixtures = { profiles: profileHistoryFixture, "protected-history": protectedHistoryFixture, "crew-media": crewMediaFixture };

function options(): { fixture: keyof typeof fixtures | keyof typeof mediaFixtures; mode: "commit" | "dry-run" } | undefined {
  try {
    const { values } = parseArgs({ options: { fixture: { type: "string" }, mode: { type: "string" } } });
    const { fixture = "identities", mode = "dry-run" } = values;
    if ((fixture === "identities" || fixture === "crew-demo" || fixture === "meetups" || fixture === "meetups-crew-demo" || fixture === "meetup-series"
      || fixture === "chat-history" || fixture === "crew-history" || fixture === "profiles"
      || fixture === "protected-history" || fixture === "crew-media")
      && (mode === "commit" || mode === "dry-run")) return { fixture, mode };
  } catch {
    // Argument values can contain paths or other private text.
  }
}

async function runMediaFixture(fixture: keyof typeof mediaFixtures, mode: "commit" | "dry-run") {
  const directory = await mkdtemp(join(tmpdir(), "folkstead-synthetic-media-"));
  try {
    const path = join(directory, "fixture.sqlite");
    const storage = openDatabase(path);
    try {
      return await importSyntheticMedia(storage.db, path, await mediaFixtures[fixture](), mode);
    } finally {
      storage.close();
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function main() {
  const parsed = options();
  if (!parsed) {
    console.error(JSON.stringify({ outcome: "refused", issues: [{ reason: "invalid-options" }] }));
    return 2;
  }
  try {
    const { fixture, mode } = parsed;
    let report: ReturnType<typeof importIdentities>;
    if (fixture === "profiles" || fixture === "protected-history" || fixture === "crew-media") report = await runMediaFixture(fixture, mode);
    else {
      const storage = openDatabase(":memory:");
      try {
        report = importIdentities(storage.db, fixtures[fixture](), mode);
      } finally {
        storage.close();
      }
    }
    console.log(JSON.stringify(report));
    return report.outcome === "refused" ? 1 : 0;
  } catch {
    console.error(JSON.stringify({ outcome: "refused", issues: [{ reason: "destination-unavailable" }] }));
    return 1;
  }
}

process.exitCode = await main();
