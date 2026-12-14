import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { openDatabase } from "../db/database.js";
import { chatHistoryFixture, crewHistoryFixture } from "./chat-history-fixture.js";
import { importIdentities } from "./import-identities.js";
import { importProfiles } from "./import-profiles.js";
import { crewDemoFixture, identityFixture } from "./synthetic-fixtures.js";
import { meetupCrewDemoFixture, meetupHistoryFixture } from "./synthetic-meetups.js";
import { profileHistoryFixture } from "./synthetic-profiles.js";

const fixtures = {
  identities: identityFixture, "crew-demo": crewDemoFixture, meetups: meetupHistoryFixture, "meetups-crew-demo": meetupCrewDemoFixture,
  "chat-history": chatHistoryFixture, "crew-history": crewHistoryFixture,
};

function options(): { fixture: keyof typeof fixtures | "profiles"; mode: "commit" | "dry-run" } | undefined {
  try {
    const { values } = parseArgs({ options: { fixture: { type: "string" }, mode: { type: "string" } } });
    const { fixture = "identities", mode = "dry-run" } = values;
    if ((fixture === "identities" || fixture === "crew-demo" || fixture === "meetups" || fixture === "meetups-crew-demo"
      || fixture === "chat-history" || fixture === "crew-history" || fixture === "profiles")
      && (mode === "commit" || mode === "dry-run")) return { fixture, mode };
  } catch {
    // Argument values can contain paths or other private text.
  }
}

async function profiles(mode: "commit" | "dry-run") {
  const directory = await mkdtemp(join(tmpdir(), "folkstead-synthetic-profiles-"));
  try {
    const databasePath = join(directory, "synthetic.sqlite");
    const storage = openDatabase(databasePath);
    try {
      const fixture = await profileHistoryFixture();
      return await importProfiles(storage.db, databasePath, fixture.source, fixture.profiles, mode);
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
    if (parsed.fixture === "profiles") {
      const report = await profiles(parsed.mode);
      console.log(JSON.stringify(report));
      return report.outcome === "refused" ? 1 : 0;
    }
    const storage = openDatabase(":memory:");
    try {
      const source = fixtures[parsed.fixture]();
      const report = importIdentities(storage.db, source, parsed.mode);
      console.log(JSON.stringify(report));
      return report.outcome === "refused" ? 1 : 0;
    } finally {
      storage.close();
    }
  } catch {
    console.error(JSON.stringify({ outcome: "refused", issues: [{ reason: "destination-unavailable" }] }));
    return 1;
  }
}

process.exitCode = await main();
